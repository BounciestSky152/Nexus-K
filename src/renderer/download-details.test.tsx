import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DownloadHero, etaSeconds, formatDuration, queueBadge, queueLine, speedSummary } from './DownloadDetails';
import type { DownloadTask } from '../shared/types';

const MiB = 1_048_576;
const base: DownloadTask = { id: 'd', kind: 'install', title: 'Age of Mythology: Retold', productId: '9NPKGVXPFRSX', destination: '/games', status: 'running', progress: 42, phase: 'Downloading and extracting game files', log: [], startedAt: '2026-12-29T20:00:00Z' };

describe('install queue details', () => {
  it('shows every detail of the running install', () => {
    const now = Date.parse('2026-12-29T21:02:00Z');
    const task: DownloadTask = { ...base, stage: 'downloading', downloadedBytes: 40 * 1024 * MiB, totalBytes: 100 * 1024 * MiB, bytesPerSecond: 80 * MiB, averageBytesPerSecond: 80 * MiB, peakBytesPerSecond: 107 * MiB,
      speedHistory: Array(20).fill(80 * MiB), diskFreeBytes: 50 * 1024 * MiB, streams: 8 };
    const html = renderToString(<DownloadHero task={task} settings={{ parallelDownloads: 4, downloadLimitMiB: 0 }} actions={<span>actions</span>} now={now} />);
    for (const text of ['Installing now', '42', '40.0 GiB', 'of 100.0 GiB', '80.0 MiB/s', 'Average 80.0 · peak 107.0 MiB/s', 'About 13 min', '1 h 2 min', '50.0 GiB free', 'Needs 10.0 GiB more space to finish', '8 parallel streams', 'No speed limit', 'Downloading and extracting', 'aria-current="step"', '<polyline'])
      expect(html).toContain(text);
    expect(etaSeconds(task)).toBeCloseTo(60 * 1024 / 80);
  });

  it('says where waiting installs are in line and how finished ones went', () => {
    expect(queueLine({ ...base, status: 'queued', progress: null }, 1)).toBe('Up next · starts when the current install finishes');
    expect(queueLine({ ...base, status: 'queued', progress: null }, 3)).toBe('#3 in line');
    expect(queueLine({ ...base, status: 'failed', error: 'Out of space', exitCode: 2 }, 0)).toBe('Out of space');
    expect(queueLine({ ...base, status: 'queued', progress: 37.6 }, 1)).toBe('Up next · 37% already downloaded');
    expect(queueLine({ ...base, status: 'queued', progress: 12 }, 2)).toBe('#2 in line · 12% already downloaded');
    expect(queueLine({ ...base, status: 'paused', progress: 37 }, 0)).toBe('Paused · 37% already downloaded · resume to pick up where it left off');
    expect(queueLine({ ...base, status: 'complete', finishedAt: '2026-12-29T22:30:00Z', totalBytes: 20 * 1024 * MiB, averageBytesPerSecond: 7 * MiB }, 0, Date.parse('2026-12-29T22:31:00Z')))
      .toMatch(/^Finished .+ · took 2 h 30 min · 20\.0 GiB · average 7\.0 MiB\/s$/);
    expect([queueBadge({ ...base, status: 'queued', progress: null }), queueBadge({ ...base, status: 'complete' }), queueBadge(base)]).toEqual(['Queued', 'Done', '42%']);
    expect([formatDuration(42), formatDuration(600), formatDuration(3720)]).toEqual(['42 s', '10 min', '1 h 2 min']);
    expect(speedSummary(500 * 1024, 2 * MiB)).toBe('Average 500 KiB/s · peak 2.0 MiB/s');
  });
});
