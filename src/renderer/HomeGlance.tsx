import { useLayoutEffect, useState, type ReactNode, type RefObject } from 'react';
import { ChevronRight, Download, Library, MonitorPlay } from 'lucide-react';
import type { AppSnapshot } from '../shared/types';
import { etaSeconds, formatDuration, formatRate } from './DownloadDetails';

/** How many columns at least `min` px wide fit an element's width, so a shelf is always exactly one full row. */
export function useFitColumns(ref: RefObject<HTMLElement | null>, min: number, deps: unknown[] = []): number {
  const [fit, setFit] = useState(6);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => { const width = element.clientWidth, gap = parseFloat(getComputedStyle(element).columnGap) || 15; if (width > 0) setFit(Math.max(1, Math.floor((width + gap) / (min + gap)))); };
    measure();
    const observer = new ResizeObserver(measure); observer.observe(element);
    return () => observer.disconnect();
  }, deps);
  return fit;
}

type Destination = 'downloads' | 'library' | 'store' | 'remote-play';

function Card({ icon, label, title, line, onClick, className = '', children }: { icon: ReactNode; label: string; title: string; line: string; onClick: () => void; className?: string; children?: ReactNode }) {
  return <button className={`hm-glance-card ${className}`} onClick={onClick}>
    <span className="hm-glance-icon">{icon}</span>
    <span className="hm-glance-copy"><small>{label}</small><strong title={title}>{title}</strong><em title={line}>{line}</em></span>
    <ChevronRight className="hm-glance-go" aria-hidden="true" />
    {children}
  </button>;
}

/** The current install at a glance: what's downloading, how fast and how long is left. */
export function HomeQueueCard({ data, go }: { data: Pick<AppSnapshot, 'downloads'>; go: (page: Destination) => void }) {
  const active = data.downloads.find(task => task.status === 'running' || task.status === 'paused');
  const waiting = data.downloads.filter(task => task.status === 'queued').length;
  if (!active) return waiting
    ? <Card icon={<Download />} label="Install Queue" title={`${waiting} ${waiting === 1 ? 'install' : 'installs'} waiting`} line="They start one at a time, in order" onClick={() => go('downloads')} />
    : <Card icon={<Download />} label="Install Queue" title="Nothing downloading" line="Find something new in the Store" onClick={() => go('store')} />;
  const percent = active.progress === null ? undefined : Math.floor(active.progress);
  const eta = etaSeconds(active);
  const line = [percent !== undefined ? `${percent}%` : '', active.status === 'paused' ? 'Paused' : active.bytesPerSecond ? formatRate(active.bytesPerSecond) : active.transferRate ?? '',
    eta !== undefined ? `${formatDuration(eta)} left` : ''].filter(Boolean).join(' · ');
  return <Card className="queue" icon={active.coverUrl ? <img src={active.coverUrl} alt="" /> : <Download />} label={active.status === 'paused' ? 'Install paused' : 'Installing now'}
    title={active.title} line={line || active.phase} onClick={() => go('downloads')}>
    <span className={`progress-track hm-glance-bar${percent === undefined && active.status !== 'paused' ? ' indeterminate' : ''}`}><i style={percent !== undefined ? { width: `${active.progress}%` } : undefined} /></span>
  </Card>;
}

export function HomeLibraryCard({ data, go }: { data: Pick<AppSnapshot, 'games' | 'gameUpdates'>; go: (page: Destination) => void }) {
  const total = data.games.length, ready = data.games.filter(game => game.installState === 'ready').length;
  const updates = Object.values(data.gameUpdates ?? {}).filter(update => update?.available).length;
  const line = !total ? 'Import a folder or install from the Store' : updates ? `${updates} ${updates === 1 ? 'update' : 'updates'} available`
    : ready === total ? 'All ready to play' : `${total - ready} still ${total - ready === 1 ? 'needs' : 'need'} setup`;
  return <Card icon={<Library />} label="My Library" title={total ? `${total} ${total === 1 ? 'game' : 'games'}` : 'No games yet'} line={line} onClick={() => go('library')} />;
}

export function HomeRemotePlayCard({ go }: { go: (page: Destination) => void }) {
  return <Card icon={<MonitorPlay />} label="Remote Play" title="Play from your Xbox" line="Stream your console into Nexus K" onClick={() => go('remote-play')} />;
}
