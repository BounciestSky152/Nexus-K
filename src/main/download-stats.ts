import { promises as fs } from 'node:fs';
import path from 'node:path';
import { DOWNLOAD_SPEED_SAMPLES, type DownloadTask } from '../shared/types.js';

export const SPEED_SAMPLE_MS = 2_000;
const DISK_CHECK_MS = 10_000;

/** Free bytes on the drive that holds target, read from the nearest folder that exists. */
export async function freeSpace(target: string): Promise<number | undefined> {
  let current = path.resolve(target);
  for (;;) {
    try { const stat = await fs.statfs(current); return stat.bavail * stat.bsize; }
    catch (error) {
      const parent = path.dirname(current);
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || parent === current) return undefined;
      current = parent;
    }
  }
}

/** The install queue's details for one running download: a speed history for the graph,
 *  peak and average speed, and the free space left on the install drive. */
export class DownloadStats {
  private sampledAt = -Infinity;
  private diskAt = -Infinity;
  private lastAt?: number;
  private activeMs = 0;
  private startBytes?: number;
  constructor(private readonly task: DownloadTask, private readonly changed: () => void,
    private readonly now: () => number = Date.now, private readonly free: (target: string) => Promise<number | undefined> = freeSpace) {}

  /** Call after each progress record has been applied to the task. */
  record(): void {
    const task = this.task, now = this.now(), running = task.status === 'running';
    if (task.downloadedBytes !== undefined) this.startBytes ??= task.downloadedBytes;
    // Only time spent downloading counts towards the average; long gaps are capped.
    if (this.lastAt !== undefined && running) this.activeMs += Math.min(Math.max(0, now - this.lastAt), 10_000);
    this.lastAt = now;
    const rate = running ? task.bytesPerSecond ?? 0 : 0;
    if (rate > (task.peakBytesPerSecond ?? 0)) task.peakBytesPerSecond = rate;
    if (task.downloadedBytes !== undefined && this.startBytes !== undefined && this.activeMs >= 5_000) {
      task.averageBytesPerSecond = Math.max(0, Math.round((task.downloadedBytes - this.startBytes) / (this.activeMs / 1000)));
    }
    if (now - this.sampledAt >= SPEED_SAMPLE_MS) {
      this.sampledAt = now;
      task.speedHistory = [...(task.speedHistory ?? []), rate].slice(-DOWNLOAD_SPEED_SAMPLES);
    }
    if (now - this.diskAt >= DISK_CHECK_MS) {
      this.diskAt = now;
      void this.free(task.destination).then(free => {
        if (free !== undefined && free !== task.diskFreeBytes) { task.diskFreeBytes = free; this.changed(); }
      }, () => undefined);
    }
  }
}
