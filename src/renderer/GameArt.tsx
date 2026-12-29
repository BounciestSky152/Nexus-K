import { useState, type CSSProperties } from 'react';

/** A stable hue (0-359) from a title, so a game without artwork keeps the same colours everywhere. */
export function titleHue(title: string): number {
  let hash = 0;
  for (const char of title) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return hash % 360;
}

/** Generated artwork for games without Store art: a colour wash from the title, with the title set large on posters. */
export function ArtFallback({ title, kind, label = true }: { title: string; kind: 'poster' | 'wide'; label?: boolean }) {
  return <span className={`art-fallback art-${kind}`} style={{ '--art-hue': titleHue(title) } as CSSProperties} aria-hidden="true">
    {label ? <span className="art-fallback-title">{title}</span> : null}
  </span>;
}

/** The first artwork that loads, or the generated fallback when none does. */
export function GameArt({ sources, title, kind, label, className = '' }: { sources: (string | undefined)[]; title: string; kind: 'poster' | 'wide'; label?: boolean; className?: string }) {
  const urls = [...new Set(sources.filter((url): url is string => Boolean(url)))];
  const key = urls.join('\n');
  const [failed, setFailed] = useState({ key: '', count: 0 });
  const index = failed.key === key ? failed.count : 0;
  const url = urls[index];
  if (!url) return <ArtFallback title={title} kind={kind} label={label} />;
  return <img className={`game-art art-${kind} ${className}`} src={url} alt="" draggable={false} referrerPolicy="no-referrer" onError={() => setFailed({ key, count: index + 1 })} />;
}
