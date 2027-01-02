// Your Xbox profile, opened from the account button, and the account switcher that right-click, a long press, the
// keyboard's menu key or a controller's View button on that button opens, as on an Xbox.
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { ArrowLeftRight, Award, Check, CircleUserRound, LoaderCircle, LogIn, MapPin, Plus, Settings2, Trophy, X } from 'lucide-react';
import type { AppSnapshot, MyProfile, SavedAccount, SavedAccounts } from '../shared/types';
import type { XboxProfileGame } from '../shared/xbox-social';
import { useConfirmation } from './Confirmation';

const switcherEvent = 'nexus-account-switcher';
export function openAccountSwitcher(): void { window.dispatchEvent(new Event(switcherEvent)); }
/** Calls `onOpen` when something asks for the account switcher. */
export function useAccountSwitcherRequests(onOpen: () => void): void {
  const callback = useRef(onOpen);
  callback.current = onOpen;
  useEffect(() => { const open = () => callback.current(); window.addEventListener(switcherEvent, open); return () => window.removeEventListener(switcherEvent, open); }, []);
}
/** The account button's right-click: a mouse, a long press on a touch screen, the menu key, or View on a controller. */
export function accountContextMenu(event: MouseEvent): void { event.preventDefault(); openAccountSwitcher(); }

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': Error:\s*/, '');
const count = (value: number) => value.toLocaleString();
/** "9 years on Xbox"; a tenure Xbox sends as something else is shown as it is. */
export function tenureLabel(tenure: string): string {
  const years = Number(tenure);
  return Number.isInteger(years) && years > 0 ? `${years} ${years === 1 ? 'year' : 'years'} on Xbox` : tenure;
}
/** "Played today", "Played yesterday", "Played 5 days ago", then the date. */
export function playedLabel(value: string | undefined, now = new Date()): string | undefined {
  const played = value ? new Date(value) : undefined;
  if (!played || Number.isNaN(played.getTime())) return;
  const day = (date: Date) => Math.floor(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 86_400_000);
  const days = day(now) - day(played);
  if (days <= 0) return 'Played today';
  if (days === 1) return 'Played yesterday';
  if (days < 7) return `Played ${days} days ago`;
  return `Played ${played.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...played.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' } })}`;
}
const accountLabel = (account: SavedAccount) => account.gamertag ?? account.username.split('@')[0];

function GameProgress({ game, installed, open }: { game: XboxProfileGame; installed?: string; open: (id: string) => void }) {
  const [failed, setFailed] = useState(false);
  const total = game.totalGamerscore ?? 0, score = Math.min(total, game.currentGamerscore ?? 0);
  const percent = total > 0 ? Math.round(score / total * 100) : undefined;
  const played = playedLabel(game.lastPlayed);
  const body = <>
    <span className="pf-game-art">{game.imageUrl && !failed ? <img src={game.imageUrl} alt="" loading="lazy" onError={() => setFailed(true)} /> : <span>{game.name}</span>}</span>
    <span className="pf-game-text">
      <strong>{game.name}</strong>
      <small>{[played, installed ? 'In your library' : undefined].filter(Boolean).join(' · ')}</small>
      {percent !== undefined ? <>
        <span className="pf-bar" role="progressbar" aria-label={`${game.name} gamerscore`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{ width: `${percent}%` }} /></span>
        <small className="pf-game-score">{game.achievementsTotal ? <span><Trophy />{game.achievementsUnlocked ?? 0} of {game.achievementsTotal}</span> : null}<span><b className="pf-g">G</b>{count(score)} / {count(total)}</span><span className="pf-percent">{percent}%</span></small>
      </> : null}
    </span>
  </>;
  // Every tile can take focus, so a controller's D-pad reaches the whole list; installed games open in the Library.
  return installed ? <button type="button" className="pf-game" onClick={() => open(installed)}>{body}</button> : <article className="pf-game" tabIndex={0}>{body}</article>;
}

export function ProfilePage({ data, avatar, membership, openSettings, openGame }: { data: AppSnapshot; avatar: ReactNode; membership?: string; openSettings: () => void; openGame: (id: string) => void }) {
  const signedIn = data.auth.stored === true;
  const [profile, setProfile] = useState<MyProfile>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setProfile(undefined); setError(undefined);
    if (!signedIn) return;
    let live = true;
    window.launcher.getMyProfile().then(value => { if (live) setProfile(value); }, reason => { if (live) setError(message(reason)); });
    return () => { live = false; };
  }, [signedIn, data.auth.username, data.auth.gamertag, attempt]);
  const details = profile?.details;
  const gamertag = details?.gamertag ?? data.auth.gamertag ?? (signedIn ? 'Microsoft account' : 'Not signed in');
  const installed = new Map(data.games.map(game => [game.title.trim().toLowerCase(), game.id]));
  const counts = details?.counts;
  const style = details?.colors?.primary ? { '--pf-color': details.colors.primary } as CSSProperties : undefined;
  return <main className="page profile-page" style={style}>
    <section className="pf-hero" aria-label="Your Xbox profile">
      <div className="pf-picture">{avatar}</div>
      <div className="pf-identity">
        <h1>{gamertag}</h1>
        {signedIn ? <div className="pf-facts">
          {details?.gamerscore ? <span className="pf-fact score" title="Gamerscore"><b className="pf-g">G</b>{count(Number(details.gamerscore))}</span> : null}
          {membership ? <span className="pf-fact membership">{membership}</span> : null}
          {details?.tenure ? <span className="pf-fact"><Award />{tenureLabel(details.tenure)}</span> : null}
          {details?.location ? <span className="pf-fact"><MapPin />{details.location}</span> : null}
        </div> : <p className="pf-bio">Sign in with your Microsoft account to see your Xbox profile, gamerscore and the games you've played.</p>}
        {details?.bio ? <p className="pf-bio">{details.bio}</p> : null}
        {counts ? <dl className="pf-counts">
          {counts.friends !== undefined ? <div><dt>Friends</dt><dd>{count(counts.friends)}</dd></div> : null}
          {counts.followers !== undefined ? <div><dt>Followers</dt><dd>{count(counts.followers)}</dd></div> : null}
          {counts.following !== undefined ? <div><dt>Following</dt><dd>{count(counts.following)}</dd></div> : null}
        </dl> : null}
      </div>
      <div className="pf-actions">
        {signedIn ? null : <button type="button" className="primary" disabled={data.auth.running} onClick={() => void window.launcher.login().catch(() => undefined)}><LogIn />Sign in</button>}
        <button type="button" className="secondary" onClick={openAccountSwitcher}><ArrowLeftRight />Switch profile</button>
        <button type="button" className="secondary" onClick={openSettings}><Settings2 />Settings</button>
      </div>
    </section>
    {error ? <p className="pf-error" role="alert">Your full profile couldn't load: {error} <button type="button" className="link-button" onClick={() => setAttempt(value => value + 1)}>Try again</button></p> : null}
    {signedIn ? <>
      <div className="section-title"><h2>Recently played</h2></div>
      <div className="pf-games" aria-busy={!profile && !error}>
        {profile ? profile.games.map(game => <GameProgress key={game.titleId} game={game} installed={installed.get(game.name.trim().toLowerCase())} open={openGame} />)
          : error ? null : Array.from({ length: 6 }, (_, index) => <div key={index} className="pf-game placeholder" aria-hidden="true"><span className="pf-game-art" /><span className="pf-game-text"><i /><i /><i /></span></div>)}
      </div>
      {profile && !profile.games.length ? <p className="pf-empty">Games you play with this account will show up here.</p> : null}
    </> : null}
  </main>;
}

export function AccountSwitcher({ data, onClose, toast }: { data: AppSnapshot; onClose: () => void; toast: (toast: { kind: 'success' | 'error'; message: string }) => void }) {
  const confirm = useConfirmation();
  const [list, setList] = useState<SavedAccounts>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    let live = true;
    window.launcher.getSavedAccounts().then(value => { if (live) setList(value); }, reason => { if (live) setError(message(reason)); });
    return () => { live = false; };
  }, []);
  // Focus the signed-in account, as an Xbox does, once the list is in; until then, the close button.
  useEffect(() => { panel.current?.querySelector<HTMLElement>(list ? '.as-card.active, .as-card' : '[data-gamepad-cancel]')?.focus({ preventScroll: true }); }, [list]);
  const choose = async (account: SavedAccount) => {
    if (account.active) { onClose(); return; }
    setBusy(account.username); setError(undefined);
    try { await window.launcher.switchAccount(account.username); toast({ kind: 'success', message: `Switched to ${accountLabel(account)}.` }); onClose(); }
    catch (reason) { setError(message(reason)); }
    finally { setBusy(undefined); }
  };
  const add = () => {
    onClose(); // Out of the way of Microsoft's sign-in window.
    void window.launcher.addAccount().then(() => toast({ kind: 'success', message: 'Account added. Switch back any time from your profile picture.' }), reason => toast({ kind: 'error', message: message(reason) }));
  };
  const remove = async (account: SavedAccount) => {
    const name = accountLabel(account);
    if (!await confirm({ title: `Remove ${name}?`, message: `${name} is signed out and removed from Nexus K on this PC. You can add it again later.`, confirmLabel: 'Remove' })) return;
    setError(undefined);
    try { setList(await window.launcher.forgetAccount(account.username)); } catch (reason) { setError(message(reason)); }
  };
  return <div className="dialog-backdrop account-switcher-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={panel} className="account-switcher" role="dialog" aria-modal="true" aria-labelledby="account-switcher-title"
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
      <header>
        <div><h2 id="account-switcher-title">Switch profile</h2><p>Choose who's playing. Accounts added here stay signed in on this PC.</p></div>
        <button type="button" className="as-close" data-gamepad-cancel aria-label="Close" onClick={onClose}><X /></button>
      </header>
      <div className="as-grid">
        {list?.accounts.map(account => <div key={account.username} className="as-slot">
          <button type="button" className={account.active ? 'as-card active' : 'as-card'} aria-current={account.active ? 'true' : undefined} disabled={Boolean(busy)} onClick={() => void choose(account)}
            aria-label={account.active ? `${accountLabel(account)}, signed in` : `Switch to ${accountLabel(account)}`}>
            <span className="as-picture">{account.avatarDataUrl ? <img src={account.avatarDataUrl} alt="" /> : <CircleUserRound />}{busy === account.username ? <span className="as-busy"><LoaderCircle className="spin" /></span> : null}</span>
            <strong>{accountLabel(account)}</strong>
            <small>{account.username}</small>
            {account.active ? <span className="as-badge"><Check />Signed in</span> : <span className="as-badge quiet">{busy === account.username ? 'Switching\u2026' : 'Switch'}</span>}
          </button>
          {!account.active && list.supported ? <button type="button" className="as-remove" disabled={Boolean(busy)} aria-label={`Remove ${accountLabel(account)} from Nexus K`} title="Remove from Nexus K" onClick={() => void remove(account)}><X /></button> : null}
        </div>)}
        {list?.supported ? <div className="as-slot"><button type="button" className="as-card add" disabled={Boolean(busy) || data.auth.running} onClick={add}>
          <span className="as-picture"><Plus /></span><strong>Add account</strong><small>Sign in with another Microsoft account</small>
        </button></div> : null}
      </div>
      {!list && !error ? <p className="as-note"><LoaderCircle className="spin" />Loading your accounts…</p> : null}
      {list && !list.supported ? <p className="as-note">Update the backend in Settings to keep more than one account in Nexus K.</p> : null}
      {error ? <p className="as-error" role="alert">{error}</p> : null}
    </section>
  </div>;
}
