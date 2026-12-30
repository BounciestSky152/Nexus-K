import type { ReactNode } from 'react';
import { Check, Clock3, Download, FolderOpen, Gauge, HardDrive, HardDriveDownload, Network, Timer } from 'lucide-react';
import { DOWNLOAD_SPEED_SAMPLES, type DownloadTask, type Settings } from '../shared/types';

export const formatBytes = (bytes: number) => bytes >= 1024 ** 4 ? `${(bytes / 1024 ** 4).toFixed(2)} TiB`
  : bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GiB`
  : bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MiB` : `${Math.max(0, Math.round(bytes / 1024))} KiB`;
export const formatRate = (bytesPerSecond: number) => `${formatBytes(bytesPerSecond)}/s`;
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} s`;
  const minutes = Math.round(total / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}
/** A time of day, with the date when it isn't today. */
export function clockTime(at: number, now = Date.now()): string {
  const time = new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return new Date(at).toDateString() === new Date(now).toDateString() ? time : `${new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${time}`;
}
/** The last 30 seconds of speed samples, so the time left doesn't jump with every burst. */
export function smoothedRate(task: DownloadTask): number | undefined {
  const recent = (task.speedHistory ?? []).slice(-15).filter(value => value > 0);
  if (recent.length >= 3) return recent.reduce((sum, value) => sum + value, 0) / recent.length;
  return task.bytesPerSecond || undefined;
}
export function etaSeconds(task: DownloadTask): number | undefined {
  if (task.status !== 'running' || !task.totalBytes || task.downloadedBytes === undefined) return undefined;
  const rate = smoothedRate(task);
  return rate ? Math.max(0, task.totalBytes - task.downloadedBytes) / rate : undefined;
}
export function queueBadge(task: DownloadTask): string {
  if (task.status === 'queued') return 'Queued';
  if (task.status === 'complete') return 'Done';
  if (task.status === 'failed') return 'Failed';
  if (task.status === 'cancelled') return 'Cancelled';
  return task.progress === null ? 'Active' : `${Math.round(task.progress)}%`;
}
/** The line under a waiting or finished entry: its place in line, or how the install went. */
export function queueLine(task: DownloadTask, position: number, now = Date.now()): string {
  const saved = task.progress ? `${Math.floor(task.progress)}% already downloaded` : '';
  if (task.status === 'queued') return position <= 1 ? `Up next · ${saved || 'starts when the current install finishes'}` : [`#${position} in line`, saved].filter(Boolean).join(' · ');
  if (task.status === 'paused') return ['Paused', saved, 'resume to pick up where it left off'].filter(Boolean).join(' · ');
  if (task.status === 'failed') return task.error ?? task.phase;
  if (task.status !== 'complete') return task.phase;
  const start = Date.parse(task.startedAt), end = task.finishedAt ? Date.parse(task.finishedAt) : Number.NaN;
  const parts = [Number.isFinite(end) ? `Finished ${clockTime(end, now)}` : 'Finished'];
  if (Number.isFinite(start) && Number.isFinite(end) && end - start >= 1000) parts.push(`took ${formatDuration((end - start) / 1000)}`);
  if (task.totalBytes) parts.push(formatBytes(task.totalBytes));
  if (task.averageBytesPerSecond) parts.push(`average ${formatRate(task.averageBytesPerSecond)}`);
  return parts.join(' · ');
}

/** "Average 80.0 · peak 107.0 MiB/s": the unit once when both share it, so the note fits its tile. */
export function speedSummary(average?: number, peak?: number): string {
  if (!average || !peak) return average ? `Average ${formatRate(average)}` : peak ? `Peak ${formatRate(peak)}` : '';
  const [value, unit] = formatBytes(average).split(' ');
  return unit === formatBytes(peak).split(' ')[1] ? `Average ${value} · peak ${formatRate(peak)}` : `Average ${formatRate(average)} · peak ${formatRate(peak)}`;
}

const STAGES = [['initializing', 'Preparing'], ['metadata', 'Reading the package'], ['downloading', 'Downloading and extracting'], ['finalizing', 'Finalizing']] as const;

function Stat({ icon, label, value, note, warn }: { icon: ReactNode; label: string; value: string; note: string; warn?: boolean }) {
  return <div className={`download-stat${warn ? ' warn' : ''}`}>{icon}<span><small>{label}</small><strong>{value}</strong><em title={note}>{note}</em></span></div>;
}

/** Speed over the last three minutes, newest on the right, like a network graph. */
export function SpeedGraph({ samples }: { samples: number[] }) {
  if (samples.length < 2) return <div className="download-graph empty"><span>The speed graph starts once game files are downloading.</span></div>;
  const peak = Math.max(...samples, 1), offset = DOWNLOAD_SPEED_SAMPLES - samples.length;
  const points = samples.map((value, index) => `${((offset + index) / (DOWNLOAD_SPEED_SAMPLES - 1) * 100).toFixed(2)},${(100 - value / peak * 74).toFixed(2)}`).join(' ');
  const first = (offset / (DOWNLOAD_SPEED_SAMPLES - 1) * 100).toFixed(2);
  return <div className="download-graph" role="img" aria-label={`Download speed over the last few minutes, peaking at ${formatRate(peak)}`}>
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <polygon className="area" points={`${first},100 ${points} 100,100`} />
      <polyline className="line" points={points} vectorEffect="non-scaling-stroke" />
    </svg>
    <span className="download-graph-label">{formatRate(peak)}</span><span className="download-graph-label bottom">Last 3 minutes</span>
  </div>;
}

/** The install that's running (or paused) now, in full detail. */
export function DownloadHero({ task, settings, actions, now = Date.now() }: {
  task: DownloadTask; settings: Pick<Settings, 'parallelDownloads' | 'downloadLimitMiB'>; actions: ReactNode; now?: number;
}) {
  const paused = task.status === 'paused';
  const percent = task.progress === null ? undefined : Math.floor(task.progress);
  const stage = STAGES.findIndex(([key]) => key === task.stage);
  const eta = etaSeconds(task);
  const started = Date.parse(task.startedAt);
  const left = task.totalBytes !== undefined && task.downloadedBytes !== undefined ? Math.max(0, task.totalBytes - task.downloadedBytes) : undefined;
  const after = task.diskFreeBytes !== undefined && left !== undefined ? task.diskFreeBytes - left : undefined;
  const kind = task.uwp ? 'UWP game' : task.kind === 'update' ? 'Update' : task.kind === 'content' ? 'Add-on' : 'Install';
  const streams = task.streams ?? settings.parallelDownloads;
  const speedNote = speedSummary(task.averageBytesPerSecond, task.peakBytesPerSecond);
  return <article className={`download-hero ${task.status}`}>
    <div className="download-hero-art">{task.coverUrl ? <img src={task.coverUrl} alt={`${task.title} artwork`} /> : <Download />}</div>
    <div className="download-hero-body">
      <header className="download-hero-head">
        <div className="download-hero-title"><span className="overline">{paused ? 'Paused' : task.finishing ? 'Finishing install' : 'Installing now'}</span><h2 title={task.title}>{task.title}</h2><small>{kind} · {task.productId}</small></div>
        <strong className="download-hero-percent">{percent === undefined ? null : <>{percent}<small>%</small></>}</strong>
      </header>
      <div className={`progress-track download-hero-bar ${percent === undefined && !paused ? 'indeterminate' : ''}`}><i style={percent !== undefined ? { width: `${task.progress}%` } : undefined} /></div>
      {stage >= 0 ? <ol className="download-stages" aria-label="Install steps">{STAGES.map(([key, label], index) =>
        <li key={key} className={index < stage ? 'done' : index === stage ? 'current' : undefined} aria-current={index === stage ? 'step' : undefined}>{index < stage ? <Check /> : <span>{index + 1}</span>}{label}</li>)}</ol>
        : <p className="download-hero-phase">{task.phase}</p>}
      <div className="download-stats">
        <Stat icon={<HardDriveDownload />} label="Downloaded" value={task.downloadedBytes !== undefined ? formatBytes(task.downloadedBytes) : '—'} note={task.totalBytes ? `of ${formatBytes(task.totalBytes)}` : 'Size not known yet'} />
        <Stat icon={<Gauge />} label="Speed" value={paused ? 'Paused' : task.bytesPerSecond ? formatRate(task.bytesPerSecond) : '—'} note={speedNote || 'Measuring…'} />
        <Stat icon={<Timer />} label="Time left" value={eta !== undefined ? `About ${formatDuration(eta)}` : paused ? 'Paused' : 'Estimating…'} note={eta !== undefined ? `Done around ${clockTime(now + eta * 1000, now)}` : left !== undefined ? `${formatBytes(left)} to go` : 'Waiting for the package size'} />
        <Stat icon={<Clock3 />} label="Running for" value={Number.isFinite(started) ? formatDuration((now - started) / 1000) : '—'} note={Number.isFinite(started) ? `Started ${clockTime(started, now)}` : ''} />
        <Stat icon={<HardDrive />} label="Install drive" value={task.diskFreeBytes !== undefined ? `${formatBytes(task.diskFreeBytes)} free` : 'Checking…'} warn={after !== undefined && after < 0}
          note={after === undefined ? 'Free space appears while downloading' : after < 0 ? `Needs ${formatBytes(-after)} more space to finish` : `${formatBytes(after)} left after this install`} />
        <Stat icon={<Network />} label="Connections" value={`${streams} parallel stream${streams === 1 ? '' : 's'}`} note={settings.downloadLimitMiB ? `Limited to ${settings.downloadLimitMiB} MiB/s` : 'No speed limit'} />
      </div>
      <SpeedGraph samples={task.speedHistory ?? []} />
      <footer className="download-hero-foot"><span className="download-hero-path" title={task.destination}><FolderOpen />{task.destination}</span>{actions}</footer>
    </div>
  </article>;
}
