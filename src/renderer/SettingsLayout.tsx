import type { ReactNode } from 'react';

/**
 * Settings building blocks. Every section reads the same way: a status card at the top with the
 * main actions, then groups of rows. Each row says what it is on the left and has its control on
 * the right, so the eye runs straight down the page.
 */

/** The card at the top of a section: what it is, how it's doing and what to do about it. */
export function SettingHero({ icon, overline, title, detail, status, children, className }: {
  icon: ReactNode; overline?: string; title: ReactNode; detail?: ReactNode; status?: ReactNode; children?: ReactNode; className?: string;
}) {
  return <section className={`set-hero${className ? ` ${className}` : ''}`}>
    <div className="set-hero-head">
      <span className="set-hero-icon" aria-hidden="true">{icon}</span>
      <div className="set-hero-text">
        {overline ? <span className="set-overline">{overline}</span> : null}
        <h2>{title}</h2>
        {detail ? <p>{detail}</p> : null}
      </div>
      {status}
    </div>
    {children}
  </section>;
}

/** A titled card of rows. */
export function SettingGroup({ title, note, children, className }: { title?: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`set-group${className ? ` ${className}` : ''}`}>
    {title ? <h3 className="set-group-title">{title}</h3> : null}
    <div className="set-group-body">{children}</div>
    {note ? <p className="set-group-note">{note}</p> : null}
  </section>;
}

/** One setting: its name and a line about it on the left, its control on the right (or under it, with `stack`). */
export function SettingRow({ icon, title, detail, children, stack = false, className }: {
  icon?: ReactNode; title: ReactNode; detail?: ReactNode; children?: ReactNode; stack?: boolean; className?: string;
}) {
  return <div className={`set-row${stack ? ' stack' : ''}${className ? ` ${className}` : ''}`}>
    {icon ? <span className="set-row-icon" aria-hidden="true">{icon}</span> : null}
    <div className="set-row-text"><strong>{title}</strong>{detail ? <small>{detail}</small> : null}</div>
    {children ? <div className="set-row-control">{children}</div> : null}
  </div>;
}

/** An on/off switch for a row. */
export function Switch({ label, checked, disabled, onChange, title }: { label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void; title?: string }) {
  return <input type="checkbox" className="set-switch" role="switch" aria-label={label} title={title} checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />;
}
