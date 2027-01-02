import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDownToLine, Battery, BatteryCharging, BatteryLow, Clock3, Gamepad2, Headphones, LayoutGrid, MessageSquare, Play, Power, Send, Trophy, Users, Zap } from 'lucide-react';
import type { AppSnapshot, GameAchievements } from '../shared/types';
import type { XboxInvite } from '../shared/xbox-social';
import { Avatar, GameInvitesCard, OverlaySocial, type SocialSummary, type SocialTab } from './OverlaySocial';
import { AchievementCard, achievementList, type AchievementFilter } from './Achievements';
import { Paged } from './Paged';
import { connectedPads } from './gamepads';
import { installGamepadNavigation } from './gamepad-navigation';
import { padCommand, useBattery, useLayout } from './handheld';
import { PadGlyph, PadSymbol } from './PadGlyph';
import { TouchKeyboard } from './TouchKeyboard';

export function elapsed(since: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60, s = seconds % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s).padStart(2, '0')}s`;
}

const activeStatuses = ['preparing', 'running', 'stopping'];

type GameTab = 'game' | 'achievements' | 'invites';
export type OverlayTab = GameTab | SocialTab;
const socialTabs: readonly OverlayTab[] = ['friends', 'messages', 'party'];
const isSocial = (tab: OverlayTab): tab is SocialTab => socialTabs.includes(tab);

/**
 * The tabs LB and RB step through, in the order they are drawn. With no game running, Handheld mode
 * keeps a Game tab to say so, while the desktop overlay says it in its left column.
 */
export function overlayTabs(running: boolean, invites: boolean, handheld: boolean): OverlayTab[] {
  const game: GameTab[] = running ? ['game', 'achievements', ...(invites ? ['invites' as const] : [])] : handheld ? ['game'] : [];
  return [...game, ...socialTabs];
}
/** The tab `delta` steps from `current`, wrapping around at either end. */
export function stepTab(tabs: readonly OverlayTab[], current: OverlayTab, delta: number): OverlayTab {
  const index = Math.max(0, tabs.indexOf(current));
  return tabs[((index + delta) % tabs.length + tabs.length) % tabs.length];
}

/** The in-game Kilohertz overlay, shown in its own always-on-top window over a running game. */
export function NexusOverlayView() {
  const [data, setData] = useState<AppSnapshot>();
  const [now, setNow] = useState(Date.now());
  const [shortcut, setShortcut] = useState('');
  const [confirmStop, setConfirmStop] = useState(false);
  const [error, setError] = useState('');
  const [achievements, setAchievements] = useState<GameAchievements>();
  const [shown, setShown] = useState(0);
  const [filter, setFilter] = useState<AchievementFilter>('all');
  const [tab, setTab] = useState<GameTab>('game');
  const [socialTab, setSocialTab] = useState<SocialTab>('friends');
  // The tab LB and RB step from: the one shown in Handheld mode, the last one chosen on the desktop.
  const [current, setCurrent] = useState<OverlayTab>('game');
  const [social, setSocial] = useState<SocialSummary>({ online: 0, unread: 0, invites: 0 });
  const [pad, setPad] = useState(false);
  const [allGameInvites, setGameInvites] = useState<XboxInvite[]>([]);
  const handheld = useLayout() === 'handheld';
  const battery = useBattery();
  const guideHeld = useRef(true);
  const choose = (next: OverlayTab) => { setCurrent(next); if (isSocial(next)) setSocialTab(next); else setTab(next); };

  useEffect(() => {
    void window.launcher.getSnapshot().then(setData);
    const off = window.launcher.onSnapshot(setData);
    void window.launcher.overlayShortcut().then(setShortcut);
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { off(); clearInterval(timer); };
  }, []);
  useEffect(() => {
    void window.launcher.getXboxGameInvites().then(setGameInvites, () => undefined);
    return window.launcher.onXboxGameInvitesChanged(setGameInvites);
  }, []);

  const operation = data?.gameOperation && activeStatuses.includes(data.gameOperation.status) ? data.gameOperation : undefined;
  const game = operation ? data?.games.find(entry => entry.id === operation.gameId) : undefined;

  useEffect(() => window.launcher.onOverlayShown(() => {
    setConfirmStop(false); setError(''); setShown(value => value + 1);
    guideHeld.current = true;
    void window.launcher.overlayShortcut().then(setShortcut);
    void window.launcher.getSnapshot().then(setData);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.nexus-overlay [data-gamepad-initial]')?.focus());
  }), []);

  useEffect(() => {
    setAchievements(undefined); setTab('game'); setCurrent(value => isSocial(value) ? value : 'game');
    if (!game) return;
    let current = true;
    void window.launcher.getGameAchievements(game.id).then(value => { if (current) setAchievements(value); }, () => undefined);
    // The session watcher pushes a fresh list when the unlocked count rises and when the overlay opens.
    const off = window.launcher.onGameAchievements(value => { if (current && value.gameId === game.id) setAchievements(value.achievements); });
    return () => { current = false; off(); };
  }, [game?.id]);

  const tabs = overlayTabs(Boolean(operation), Boolean(game), handheld);
  const shownTab = tabs.includes(current) ? current : tabs[0];
  // A controller moves around the overlay as it does in Nexus K: A selects, B closes a conversation or
  // picker, cancels Quit, then resumes the game, LB and RB switch tabs, and the right stick scrolls.
  const nav = useRef({ back: () => {}, page: (_delta: number) => {} });
  nav.current = {
    back: () => { if (confirmStop) setConfirmStop(false); else void window.launcher.overlayHide(); },
    page: delta => choose(stepTab(tabs, shownTab, delta)),
  };
  useEffect(() => installGamepadNavigation(window, { mode: setPad, back: () => nav.current.back(), page: delta => nav.current.page(delta) }), []);
  // The Xbox button resumes too. A press that opened the overlay doesn't count; it must be let go first.
  useEffect(() => {
    let frame = 0;
    const poll = () => {
      const guide = connectedPads().some(pad => pad.buttons[16]?.pressed === true);
      if (guide && !guideHeld.current && document.hasFocus()) void window.launcher.overlayHide();
      guideHeld.current = guide;
      frame = requestAnimationFrame(poll);
    };
    frame = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(frame);
  }, []);

  async function stop() {
    if (!confirmStop) { setConfirmStop(true); return; }
    try { await window.launcher.cancelGame(); await window.launcher.overlayHide(); }
    catch (reason) { setError(reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(reason)); }
    setConfirmStop(false);
  }

  const art = game?.heroUrl ?? game?.coverUrl ?? game?.coverDataUrl;
  const unlocked = achievements?.items?.filter(item => item.state === 'unlocked' && !item.revoked) ?? [];
  const total = achievements?.items?.length ?? 0;
  const score = unlocked.reduce((sum, item) => sum + (item.gamerscore ?? 0), 0);
  const listed = achievementList(achievements?.items ?? [], filter);
  const gameInvites = allGameInvites.filter(invite => invite.expiresAt > now);
  const download = data?.downloads.find(task => task.status === 'running' || task.status === 'paused');
  const clock = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  // After LB or RB, or when the overlay opens, a controller starts on Resume or on the tab just chosen.
  const initial = (value: OverlayTab) => value === shownTab && !(value === 'game' && operation) ? '' : undefined;
  const hide = (event: { target: EventTarget; currentTarget: EventTarget }) => { if (event.target === event.currentTarget) void window.launcher.overlayHide(); };

  const gameTabButton = (value: GameTab, label: string, icon: ReactNode, badge?: ReactNode) =>
    <button role="tab" aria-selected={tab === value} className={tab === value ? 'active' : ''} data-gamepad-initial={initial(value)} onClick={() => choose(value)}>{icon}{label}{badge}</button>;
  const nowPlaying = operation ? <section className="overlay-card overlay-now">
    <div className="art" style={art ? { backgroundImage: `url("${art}")` } : undefined} />
    <div className="copy">
      <span className="overline">{operation.status === 'running' ? 'Now playing' : operation.status === 'stopping' ? 'Stopping' : 'Starting'}</span>
      <h1>{game?.title ?? operation.title}</h1>
      <div className="meta"><span><Clock3 />{elapsed(operation.startedAt, now)} this session</span>{total ? <span><Trophy />{unlocked.length} / {total}{score ? ` · ${score} G` : ''}</span> : null}</div>
      {operation.phase && operation.status !== 'running' ? <div className="meta"><span>{operation.phase}</span></div> : null}
    </div>
  </section> : null;
  const actionButtons = operation ? <>
    <button className="primary-action" data-gamepad-initial={shownTab === 'game' ? '' : undefined} onClick={() => void window.launcher.overlayHide()}><Play />Resume game<small>{shortcut || 'Esc'}</small></button>
    <button onClick={() => void window.launcher.overlayOpenLauncher()}><LayoutGrid />Open Nexus K</button>
    <button className="danger-action" disabled={operation.status === 'stopping'} onClick={() => void stop()}><Power />{confirmStop ? 'Press again to quit the game' : 'Quit game'}</button>
  </> : null;
  const errorNote = error ? <div className="overlay-section"><span className="error-text">{error}</span></div> : null;
  const downloadNote = download ? <div className="overlay-section"><h2><ArrowDownToLine style={{ width: 12, height: 12, verticalAlign: -2 }} /> Downloading</h2>
    <div className="row"><b>{download.title}</b><span>{download.status === 'paused' ? 'Paused' : download.progress === null ? 'Active' : `${Math.round(download.progress)}%`}</span></div>
    {download.progress !== null ? <div className="bar"><i style={{ width: `${download.progress}%` }} /></div> : null}
  </div> : null;
  const achievementsCard = <section className="overlay-card overlay-achievements">
    {!achievements ? <p className="overlay-note">Loading achievements…</p> : achievements.status === 'available' && total ? <>
      <div className="bar"><i style={{ width: `${Math.round(unlocked.length / Math.max(1, total) * 100)}%` }} /></div>
      <header><div className="overlay-pills" role="group" aria-label="Show achievements">{([['all', 'All'], ['unlocked', 'Unlocked'], ['locked', 'Locked']] as const).map(([value, label]) =>
        <button key={value} className={filter === value ? 'active' : ''} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div>
        <span>{unlocked.length} / {total}{score ? ` · ${score} G` : ''}</span></header>
      {listed.length ? <Paged key={filter} as="ul" listClassName="achievements-list" label="achievements" items={listed} keyOf={item => item.id} render={item => <AchievementCard item={item} />} />
        : <p className="overlay-note">{filter === 'unlocked' ? 'Nothing unlocked yet.' : 'Everything is unlocked.'}</p>}
    </> : <p className="overlay-note">{achievements.status === 'signed-out' ? 'Sign in to see achievements.' : achievements.status === 'unsupported' ? 'Update the Xodus backend in Settings to see achievements.'
      : achievements.status === 'available' ? 'This game has no achievements.' : 'Achievements aren\u2019t available for this game right now.'}</p>}
  </section>;
  const invitesCard = game ? <GameInvitesCard game={{ id: game.id, title: game.title }} invites={gameInvites} visibleKey={shown} /> : null;
  const noGame = <div className="overlay-card nexus-overlay-empty"><strong>No game is running.</strong><button className="primary" data-gamepad-initial={initial('game')} onClick={() => void window.launcher.overlayHide()}>Close</button></div>;

  if (handheld) {
    const player = data?.auth.stored ? data.auth.gamertag ?? data.auth.username ?? 'Player' : undefined;
    const partyBadge = social.party !== undefined ? social.party || '…' : social.invites || undefined;
    const info: Record<OverlayTab, { label: string; icon: ReactNode; badge?: ReactNode; alert?: boolean }> = {
      game: { label: 'Game', icon: <Gamepad2 /> },
      achievements: { label: 'Achievements', icon: <Trophy />, badge: total && shownTab === 'achievements' ? `${unlocked.length}/${total}` : undefined },
      invites: { label: 'Game invites', icon: <Send />, badge: gameInvites.length || undefined, alert: true },
      friends: { label: 'Friends', icon: <Users />, badge: social.online || undefined },
      messages: { label: 'Messages', icon: <MessageSquare />, badge: social.unread || undefined, alert: true },
      party: { label: 'Party', icon: <Headphones />, badge: partyBadge, alert: social.party === undefined },
    };
    const level = battery ? Math.round(battery.level * 100) : 0;
    return <div className="nexus-overlay handheld" onClick={hide}>
      <header className="nexus-overlay-top overlay-hh-bar">
        <div className="overlay-brand"><Zap aria-hidden="true" /><span>Kilohertz</span></div>
        <div className="overlay-hh-switch">
          <PadGlyph button="lb" hidden />
          <nav className="overlay-hh-tabs" role="tablist" aria-label="Kilohertz">{tabs.map(value => {
            const { label, icon, badge, alert } = info[value], active = value === shownTab;
            return <button key={value} role="tab" aria-selected={active} aria-label={badge ? `${label}, ${badge}` : label} title={label} className={active ? 'active' : ''}
              data-gamepad-initial={initial(value)} onClick={() => choose(value)}>{icon}{active ? <span>{label}</span> : null}{badge ? <b className={alert ? 'alert' : ''}>{badge}</b> : null}</button>;
          })}</nav>
          <PadGlyph button="rb" hidden />
        </div>
        {player ? <span className="overlay-hh-player" title={player}><Avatar src={data?.auth.avatarDataUrl} name={player} size={36} /></span> : null}
      </header>
      <div className="overlay-hh-body">
        {shownTab === 'game' ? operation ? <div className="overlay-hh-game">
          {nowPlaying}
          <div className="overlay-actions overlay-hh-actions">{actionButtons}</div>
          {error || download ? <section className="overlay-card overlay-hh-status">{errorNote}{downloadNote}</section> : null}
        </div> : noGame : null}
        {shownTab === 'achievements' && operation ? achievementsCard : null}
        {shownTab === 'invites' ? invitesCard : null}
        <div className="overlay-hh-social" hidden={!isSocial(shownTab)}><OverlaySocial visibleKey={shown} tab={socialTab} onTab={choose} bare summary={setSocial} /></div>
      </div>
      <footer className="handheld-guide overlay-hh-guide" aria-label="Controller buttons">
        <span className="guide-hint"><PadGlyph button="a" />Select</span>
        <button type="button" className="guide-hint" data-gamepad-skip onClick={() => padCommand('back')}><PadGlyph button="b" />{confirmStop ? 'Cancel' : 'Back'}</button>
        <span className="guide-hint"><PadGlyph button="lb" /><PadGlyph button="rb" />Switch tabs</span>
        <span className="guide-status">
          {battery ? <span className="guide-battery" aria-label={`Battery ${level}%${battery.charging ? ', charging' : ''}`}>{battery.charging ? <BatteryCharging /> : battery.level <= 0.2 ? <BatteryLow /> : <Battery />}{level}%</span> : null}
          <time>{new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
        </span>
      </footer>
      <TouchKeyboard />
    </div>;
  }

  return <div className="nexus-overlay" onClick={hide}>
    <header className="nexus-overlay-top"><div className="overlay-brand"><Zap aria-hidden="true" /><span>Kilohertz</span></div>
      {data?.auth.stored ? <div className="overlay-account"><Avatar src={data.auth.avatarDataUrl} name={data.auth.gamertag ?? data.auth.username ?? 'Player'} size={38} />
        <span><b>{data.auth.gamertag ?? data.auth.username}</b><small>{data.auth.subscription?.status === 'active' ? 'Game Pass' : 'Xbox'}</small></span></div> : null}
      <span className="clock">{clock}</span></header>
    <div className="nexus-overlay-body"><div className="overlay-column" data-gamepad-column>{operation ? <>
      <div className="overlay-card"><div className="social-tabs overlay-tabs" role="tablist" aria-label="Game overlay">
        {gameTabButton('game', 'Game', <Gamepad2 />)}
        {gameTabButton('achievements', 'Achievements', <Trophy />, total ? <b>{unlocked.length}/{total}</b> : null)}
        {game ? gameTabButton('invites', 'Game invites', <Send />, gameInvites.length ? <b className="alert">{gameInvites.length}</b> : null) : null}
      </div></div>
      {tab === 'game' ? <>
      {nowPlaying}
      <section className="overlay-card">
        <div className="overlay-actions">{actionButtons}</div>
        {errorNote}
        {downloadNote}
      </section>
      </> : tab === 'invites' && game ? invitesCard : achievementsCard}
    </> : noGame}</div>
    <OverlaySocial visibleKey={shown} tab={socialTab} onTab={choose} initialTab={isSocial(shownTab)} /></div>
    <footer className="nexus-overlay-hints">{pad ? <>
      <span><kbd><PadSymbol button="a" /></kbd>Select</span><span><kbd><PadSymbol button="b" /></kbd>Back</span><span><kbd><PadSymbol button="lb" /></kbd><kbd><PadSymbol button="rb" /></kbd>Switch tabs</span>
    </> : <><span><kbd>Esc</kbd>Resume</span>{shortcut ? <span><kbd>{shortcut}</kbd>Toggle overlay</span> : null}<span><kbd><PadSymbol button="b" /></kbd>Back on controller</span></>}</footer>
  </div>;
}
