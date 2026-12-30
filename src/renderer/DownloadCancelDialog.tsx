import { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { DownloadCancelOptions, DownloadTask } from '../shared/types';

export function DownloadCancelDialog({ task, options, loading, busy, error, close, choose }: {
  task: DownloadTask; options?: DownloadCancelOptions; loading: boolean; busy: boolean; error?: string;
  close: () => void; choose: (mode: 'keep' | 'delete-files') => void;
}) {
  const [confirmed, setConfirmed] = useState(false), dialog = useRef<HTMLElement>(null);
  const state = useRef({ busy, close }); state.current = { busy, close };
  const active = ['running', 'paused', 'queued'].includes(task.status);
  const canDelete = task.kind === 'install' && !task.gameId && options?.deleteFilesAllowed === true;
  // Nothing downloaded yet: cancelling only takes it out of the queue.
  const nothing = options?.nothingToDelete === true;
  useEffect(() => {
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    dialog.current?.querySelector<HTMLElement>('[data-gamepad-initial]')?.focus({ preventScroll: true });
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); if (!state.current.busy) state.current.close(); }
      if (event.key === 'Tab') {
        const controls = [...dialog.current!.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)')];
        if (!dialog.current?.contains(document.activeElement) || event.shiftKey && document.activeElement === controls[0] || !event.shiftKey && document.activeElement === controls.at(-1)) {
          event.preventDefault(); (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
        }
      }
    };
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('keydown', key, true); if (origin?.isConnected) origin.focus({ preventScroll: true }); };
  }, []);
  return <div className="dialog-backdrop" onMouseDown={event => { if (!busy && event.target === event.currentTarget) close(); }}>
    <section ref={dialog} className="game-dialog download-cancel-dialog" role="dialog" aria-modal="true" aria-label="Cancel download" aria-busy={busy}>
      <h2>Cancel {task.title}?</h2>
      <p>{nothing ? 'It comes out of the Install Queue.' : 'Keep what\'s downloaded so you can finish it later, or delete it. To stop for now, pause it instead.'}</p>
      {nothing ? null : <code className="remove-path">{task.destination}</code>}
      <p>{loading ? 'Checking what can be deleted…' : options?.reason
        ?? (task.kind !== 'install' || task.gameId ? 'This game is in your library, so its files stay.' : 'Only this game\'s folder is deleted. Other games aren\'t affected.')}</p>
      {canDelete ? <label className="download-delete-confirm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.target.checked)} />Permanently delete this folder and everything in it. This can't be undone.</label> : null}
      {!active && !busy ? <p role="status">This download has already ended.</p> : null}
      {busy ? <p role="status">Stopping the download. Files will not be removed until it has fully stopped.</p> : null}
      {error ? <p className="error-text" role="alert">{error}</p> : null}
      <div className="dialog-actions">
        <button className="secondary" data-gamepad-cancel disabled={busy} onClick={close}>Go back</button>
        <button className="secondary" data-gamepad-initial disabled={busy || !active} onClick={() => choose('keep')}>{nothing ? 'Cancel download' : 'Cancel and keep files'}</button>
        {nothing ? null : <button className="secondary danger" disabled={busy || !active || loading || !canDelete || !confirmed} onClick={() => choose('delete-files')}><Trash2 />Cancel and delete files</button>}
      </div>
    </section>
  </div>;
}
