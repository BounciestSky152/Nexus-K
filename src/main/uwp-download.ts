import { createWriteStream, promises as fs } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { networkError } from './store-packages.js';

export interface PackageProgress { downloadedBytes: number; totalBytes?: number; bytesPerSecond: number }

/** The unfinished download of a Store package sits next to it until every byte has arrived. */
export const partialPackage = (target: string) => `${target}.part`;

/**
 * Downloads a UWP Store package to `target`. A `.part` file left by an earlier attempt is continued
 * with a Range request; if the server sends the whole file instead, the download starts over.
 * Aborting the signal stops it and keeps what has arrived.
 */
export async function downloadPackage(url: string, target: string, signal: AbortSignal, progress: (value: PackageProgress) => void,
  fetcher: typeof fetch = fetch, now: () => number = Date.now): Promise<void> {
  const partial = partialPackage(target);
  let have = await fs.stat(partial).then(stat => stat.size, () => 0);
  const request = () => fetcher(url, { headers: have ? { Range: `bytes=${have}-` } : {}, signal })
    .catch(error => { throw signal.aborted ? error : networkError(new URL(url).host, error); });
  let response = await request();
  if (have && response.status === 416) {
    // What was kept no longer matches the package: start over.
    await fs.rm(partial, { force: true });
    have = 0;
    response = await request();
  }
  if (!response.ok || !response.body) throw Error(`Microsoft's download server turned the download down (HTTP ${response.status}). Retry gets a fresh link and picks up where it left off.`);
  if (have && response.status !== 206) have = 0;
  const length = Number(response.headers.get('content-length') ?? '') || undefined;
  const total = length === undefined ? undefined : have + length;
  let received = have, windowAt = now(), windowBytes = 0, rate = 0, reportedAt = 0;
  progress({ downloadedBytes: received, totalBytes: total, bytesPerSecond: 0 });
  const counter = new Transform({ transform(chunk: Buffer, _encoding, done) {
    received += chunk.length; windowBytes += chunk.length;
    const at = now();
    if (at - windowAt >= 1_000) { rate = Math.round(windowBytes / ((at - windowAt) / 1_000)); windowAt = at; windowBytes = 0; }
    if (at - reportedAt >= 250) { reportedAt = at; progress({ downloadedBytes: received, totalBytes: total, bytesPerSecond: rate }); }
    done(null, chunk);
  } });
  await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), counter,
    createWriteStream(partial, { flags: have ? 'a' : 'w' }), { signal });
  if (total !== undefined && received !== total) throw Error('The download ended before the whole package arrived. Retry to continue it.');
  progress({ downloadedBytes: received, totalBytes: total ?? received, bytesPerSecond: 0 });
  await fs.rename(partial, target);
}
