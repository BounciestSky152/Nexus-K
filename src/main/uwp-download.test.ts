import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { downloadPackage, partialPackage } from './uwp-download.js';

let root: string, target: string;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-uwp-download-')); target = path.join(root, 'Game.appx'); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

const reply = (body: string, status = 200) => new Response(body, { status, headers: { 'content-length': String(Buffer.byteLength(body)) } });
const fetcher = (...replies: ((init?: RequestInit) => Response)[]) => {
  const ranges: (string | undefined)[] = [];
  const fn = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    ranges.push((init?.headers as Record<string, string> | undefined)?.Range);
    return replies.shift()!(init);
  });
  return Object.assign(fn as unknown as typeof fetch, { ranges });
};
const get = (fetch: typeof fetch, progress = vi.fn()) => downloadPackage('https://tlu.dl.delivery.mp.microsoft.com/x', target, new AbortController().signal, progress, fetch);

it('downloads the package next to its final name and moves it there only when every byte arrived', async () => {
  const progress = vi.fn(), fetch = fetcher(() => reply('package bytes'));
  await get(fetch, progress);
  expect(await fs.readFile(target, 'utf8')).toBe('package bytes');
  await expect(fs.access(partialPackage(target))).rejects.toThrow();
  expect(progress).toHaveBeenLastCalledWith({ downloadedBytes: 13, totalBytes: 13, bytesPerSecond: 0 });
});
it('continues a kept download from where it stopped', async () => {
  await fs.writeFile(partialPackage(target), 'hello ');
  const progress = vi.fn(), fetch = fetcher(() => reply('world', 206));
  await get(fetch, progress);
  expect(fetch.ranges).toEqual(['bytes=6-']);
  expect(await fs.readFile(target, 'utf8')).toBe('hello world');
  expect(progress).toHaveBeenNthCalledWith(1, { downloadedBytes: 6, totalBytes: 11, bytesPerSecond: 0 });
});
it('starts over when the server sends the whole file, or the kept part no longer fits', async () => {
  await fs.writeFile(partialPackage(target), 'stale');
  await get(fetcher(() => reply('fresh package')));
  expect(await fs.readFile(target, 'utf8')).toBe('fresh package');
  await fs.writeFile(partialPackage(target), 'too long already');
  const fetch = fetcher(() => reply('', 416), () => reply('new'));
  await get(fetch);
  expect(fetch.ranges).toEqual(['bytes=16-', undefined]);
  expect(await fs.readFile(target, 'utf8')).toBe('new');
});
it('keeps what arrived when the download is cut short or turned down', async () => {
  const short = fetcher(() => new Response('part', { headers: { 'content-length': '10' } }));
  await expect(get(short)).rejects.toThrow();
  await expect(fs.access(target)).rejects.toThrow();
  expect(await fs.readFile(partialPackage(target), 'utf8')).toBe('part');
  await expect(get(fetcher(() => reply('', 403)))).rejects.toThrow('HTTP 403');
});
