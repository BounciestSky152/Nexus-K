import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export type Choice = readonly [value: string, label: string];

/** A drop-down drawn as a pill button, like the buttons beside it. Its choices open in a dialog that works the same
 * with a mouse, touch, the keyboard or a controller: A opens it, the D-pad moves, A picks and B cancels. */
export function ChoicePicker({ title, detail, value, choices, disabled, onChange }: { title: string; detail?: string; value: string; choices: readonly Choice[]; disabled?: boolean; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = choices.find(([key]) => key === value)?.[1] ?? choices[0]?.[1] ?? '';
  const close = () => { setOpen(false); trigger.current?.focus({ preventScroll: true }); };
  return <>
    <button ref={trigger} type="button" className="secondary choice-picker" aria-haspopup="dialog" aria-expanded={open} aria-label={`${title}: ${label}`} disabled={disabled} onClick={() => setOpen(true)}><span>{label}</span><ChevronDown /></button>
    {open ? createPortal(<ChoiceDialog title={title} detail={detail} value={value} choices={choices} close={close} choose={next => { close(); if (next !== value) onChange(next); }} />, document.body) : null}
  </>;
}

function ChoiceDialog({ title, detail, value, choices, choose, close }: { title: string; detail?: string; value: string; choices: readonly Choice[]; choose: (value: string) => void; close: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const current = list.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? list.current?.querySelector<HTMLElement>('button');
    current?.focus({ preventScroll: true });
    current?.scrollIntoView({ block: 'nearest' });
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeRef.current(); } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  return <div className="dialog-backdrop choice-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <section className="game-dialog choice-dialog" role="dialog" aria-modal="true" aria-label={title}>
      <h2>{title}</h2>
      {detail ? <p className="choice-detail">{detail}</p> : null}
      <div ref={list} className="choice-list">{choices.map(([key, text]) => <button key={key} type="button" className="choice-option" aria-pressed={key === value} data-gamepad-initial={key === value ? '' : undefined} onClick={() => choose(key)}><span>{text}</span>{key === value ? <Check /> : null}</button>)}</div>
      <div className="dialog-actions"><button type="button" className="secondary" data-gamepad-cancel onClick={close}>Cancel</button></div>
    </section>
  </div>;
}
