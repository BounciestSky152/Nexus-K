import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { DownloadStats, freeSpace } from './download-stats.js';
import { DOWNLOAD_SPEED_SAMPLES, type DownloadTask } from '../shared/types.js';

const task = (): DownloadTask => ({ id: 't', title: 'Game', productId: '9N', destination: '/games', status: 'running', progress: 0, phase: 'Downloading', log: [], startedAt: new Date(0).toISOString() });

describe('install queue download stats', () => {
  it('keeps a 2-second speed history, the peak, an average over active time and the drive space', async () => {
    let now = 0; const changed = vi.fn(); const free = vi.fn(async () => 50_000);
    const value = { ...task(), downloadedBytes: 1_000, bytesPerSecond: 100 };
    const stats = new DownloadStats(value, changed, () => now, free);
    stats.record();
    expect(value.speedHistory).toEqual([100]);
    await Promise.resolve(); await Promise.resolve();
    expect(value.diskFreeBytes).toBe(50_000); expect(changed).toHaveBeenCalledTimes(1);
    now = 1_000; Object.assign(value, { downloadedBytes: 1_300, bytesPerSecond: 300 }); stats.record();
    expect(value.speedHistory).toEqual([100]); // next sample after 2 s
    expect(value.peakBytesPerSecond).toBe(300);
    for (let second = 2; second <= 6; second++) { now = second * 1_000; Object.assign(value, { downloadedBytes: 1_000 + second * 200, bytesPerSecond: 200 }); stats.record(); }
    expect(value.speedHistory).toEqual([100, 200, 200, 200]); // samples at 0, 2, 4 and 6 s
    expect(value.averageBytesPerSecond).toBe(200); // 1,200 bytes over 6 active seconds
    // Paused time doesn't lower the average, and the graph shows the pause as zero.
    now = 60_000; Object.assign(value, { status: 'paused', bytesPerSecond: 0 }); stats.record();
    expect(value.averageBytesPerSecond).toBe(200); expect(value.speedHistory?.at(-1)).toBe(0);
    expect(free).toHaveBeenCalledTimes(2); // every 10 s at most
  });

  it('keeps only the last three minutes of samples', () => {
    let now = 0; const value = { ...task(), bytesPerSecond: 5 };
    const stats = new DownloadStats(value, () => {}, () => now, async () => undefined);
    for (let index = 0; index < DOWNLOAD_SPEED_SAMPLES + 10; index++) { now = index * 2_000; stats.record(); }
    expect(value.speedHistory).toHaveLength(DOWNLOAD_SPEED_SAMPLES);
  });

  it('reads free space from the nearest folder that exists', async () => {
    const free = await freeSpace(path.join(os.tmpdir(), 'nexus-k-no-such-folder', 'Games', 'Title'));
    expect(free).toBeGreaterThan(0);
  });
});
