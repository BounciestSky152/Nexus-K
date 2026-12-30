import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react';
import { Copy, Gamepad2, Hand, LoaderCircle, LogIn, LogOut, Maximize, Minimize, MonitorPlay, Power, RefreshCw, Settings2, Square } from 'lucide-react';
import type { RemotePlayAccount, RemotePlayConsole } from '../shared/types';
import { BUTTON, mergePads, NEUTRAL, padState, type PadState } from './remote-play-protocol';
import { RemoteStream, type StreamStatus } from './remote-play-stream';

type Toast = { kind: 'success' | 'error' | 'info'; message: string };
const touchKey = 'xodus-nexus.remote-play-touch';
const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// The stream lives outside the page, so it keeps playing (and you keep hearing it) while other pages
// are open. The controller goes to the stream only while Remote Play's page shows it ("captured").
type Live = { console: RemotePlayConsole; status: StreamStatus; stream: RemoteStream; captured: boolean };
const state = { live: undefined as Live | undefined, touch: false, shown: false, waitRelease: false };
const listeners = new Set<() => void>(), endedListeners = new Set<(error: string) => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const notify = () => listeners.forEach(listener => listener());
const touchPad: PadState = { ...NEUTRAL };

function capture(on: boolean): void {
  const live = state.live;
  const captured = Boolean(on && live && live.status === 'playing' && state.shown);
  // Nexus K's own controller navigation pauses while the stream has the controller.
  if (captured) document.documentElement.dataset.remotePlay = 'captured'; else delete document.documentElement.dataset.remotePlay;
  if (captured) state.waitRelease = true;
  if (live && live.captured !== captured) { state.live = { ...live, captured }; notify(); }
}

function physicalPads(): PadState[] {
  const pads = [...navigator.getGamepads()].flatMap(pad => pad?.connected && pad.mapping === 'standard' ? [padState(pad)] : []);
  // A button still held from Nexus K (such as the A that chose Back to game) never reaches the game.
  if (state.waitRelease) {
    if (pads.some(pad => pad.buttons || pad.lt > 0.1 || pad.rt > 0.1)) return [];
    state.waitRelease = false;
  }
  return pads;
}

function streamInput(): PadState | null {
  if (!state.live?.captured || !document.hasFocus()) return state.live?.captured && state.touch ? touchPad : null;
  const pads = physicalPads();
  if (state.touch) pads.push(touchPad);
  return pads.length ? mergePads(pads) : null;
}

function startStream(target: RemotePlayConsole): void {
  stopStream();
  const stream: RemoteStream = new RemoteStream({
    service: {
      start: id => window.launcher.startRemotePlay(id),
      offer: (session, sdp) => window.launcher.remotePlayOffer(session, sdp),
      candidates: (session, local) => window.launcher.remotePlayCandidates(session, local),
      stop: session => window.launcher.stopRemotePlay(session),
    },
    input: streamInput,
    status: (status, error) => {
      if (state.live?.stream !== stream) return;
      if (status === 'ended') { state.live = undefined; capture(false); notify(); if (error) endedListeners.forEach(listener => listener(error)); return; }
      state.live = { ...state.live, status }; notify();
      if (status === 'playing') capture(true);
    },
    rumble: rumble => {
      if (!state.live?.captured) return;
      for (const pad of navigator.getGamepads()) {
        if (pad?.connected && pad.vibrationActuator) void pad.vibrationActuator.playEffect('dual-rumble', { startDelay: rumble.delay, duration: rumble.duration, strongMagnitude: rumble.strong, weakMagnitude: rumble.weak }).catch(() => undefined);
      }
    },
  });
  state.live = { console: target, status: 'starting', stream, captured: false };
  notify();
  stream.connect(target.id).catch(error => {
    if (state.live?.stream !== stream) return;
    stream.close();
    endedListeners.forEach(listener => listener(message(error)));
  });
}

function stopStream(): void {
  const live = state.live;
  state.live = undefined;
  capture(false);
  live?.stream.close();
  notify();
}

/** Whether a Remote Play stream is running (on any page). */
export function useRemotePlayStreaming(): boolean { return useSyncExternalStore(subscribe, () => Boolean(state.live)); }
/** View + Menu on a controller: the controller comes back to Nexus K. */
export function releaseRemotePlay(): void { capture(false); }
/** The stream ended on its own, such as when the connection was lost. */
export function onRemotePlayEnded(listener: (error: string) => void): () => void { endedListeners.add(listener); return () => { endedListeners.delete(listener); }; }

export function RemotePlayPage({ toast }: { toast: (value: Toast) => void }) {
  const live = useSyncExternalStore(subscribe, () => state.live);
  const [account, setAccount] = useState<RemotePlayAccount>();
  const [consoles, setConsoles] = useState<RemotePlayConsole[]>();
  const [busy, setBusy] = useState<'sign-in' | 'refresh' | 'sign-out'>();
  async function refresh() {
    setBusy('refresh');
    try { setConsoles(await window.launcher.remotePlayConsoles()); }
    catch (error) { toast({ kind: 'error', message: message(error) }); setAccount(await window.launcher.remotePlayAccount().catch(() => undefined)); }
    finally { setBusy(undefined); }
  }
  useEffect(() => { void window.launcher.remotePlayAccount().then(setAccount, error => { setAccount({ signedIn: false }); toast({ kind: 'error', message: message(error) }); }); }, []);
  // The list (and each console's power state) refreshes on sign-in and whenever a stream ends.
  useEffect(() => { if (account?.signedIn && !live) void refresh(); }, [account?.signedIn, Boolean(live)]);
  async function signIn() {
    setBusy('sign-in');
    try { setAccount(await window.launcher.signInRemotePlay()); } catch (error) { toast({ kind: 'error', message: message(error) }); } finally { setBusy(undefined); }
  }
  async function signOut() {
    setBusy('sign-out');
    stopStream();
    try { await window.launcher.signOutRemotePlay(); setAccount({ signedIn: false }); setConsoles(undefined); toast({ kind: 'success', message: 'Signed out of Remote Play.' }); }
    catch (error) { toast({ kind: 'error', message: message(error) }); } finally { setBusy(undefined); }
  }
  if (live) return <RemoteStage live={live} />;
  const setup = <section className="rp-setup" aria-label="Set up your console">
    <h2 className="rp-setup-head">Console setup</h2>
    <div className="rp-setup-items">
      <article><span className="rp-icon"><Settings2 /></span><div><h3>Turn on remote features</h3><p>On your Xbox: Settings › Devices &amp; connections › Remote features › Enable remote features.</p></div></article>
      <article><span className="rp-icon"><Power /></span><div><h3>Let it wake from sleep</h3><p>In Settings › General › Power options, choose Sleep so Remote Play can turn your console on.</p></div></article>
      <article><span className="rp-icon"><Gamepad2 /></span><div><h3>Controller or touch</h3><p>Play with a controller or the on-screen touch controls. Press View and Menu together to get back to Nexus K.</p></div></article>
    </div>
  </section>;
  if (!account) return <main className="page remote-play-page"><div className="remote-play-loading"><LoaderCircle className="spin" /><span>Loading Remote Play…</span></div></main>;
  const ready = consoles?.filter(item => item.power !== 'off').length ?? 0;
  return <main className="page remote-play-page">
    <section className={`rp-hero${account.signedIn ? '' : ' signed-out'}`}>
      <div className="rp-hero-copy">
        <span className="overline">Remote Play</span>
        <h1>Play your Xbox here</h1>
        <p>{account.signedIn
          ? `${account.gamertag ? `Signed in as ${account.gamertag}. ` : ''}Pick a console to play it right here.`
          : 'Sign in with the Microsoft account your console uses. Nexus K shows your consoles and plays them right here.'}</p>
        <div className="rp-hero-actions">{account.signedIn ? <>
          <button className="secondary hm-glass" disabled={Boolean(busy)} onClick={() => void refresh()}><RefreshCw className={busy === 'refresh' ? 'spin' : undefined} />Refresh</button>
          <button className="secondary hm-glass" disabled={Boolean(busy)} onClick={() => void signOut()}><LogOut />Sign out</button>
        </> : <button className="primary" disabled={busy === 'sign-in'} onClick={() => void signIn()}>{busy === 'sign-in' ? <LoaderCircle className="spin" /> : <LogIn />}Sign in</button>}</div>
      </div>
      <RemotePlayArt />
    </section>
    {account.signedIn ? <section aria-label="Your consoles">
      <div className="section-title"><h2>Your consoles</h2>{consoles?.length ? <span className="rp-count">{consoles.length === 1 ? '1 console' : `${consoles.length} consoles`} · {ready} ready to play</span> : null}</div>
      {consoles === undefined ? <div className="remote-play-loading"><LoaderCircle className="spin" /><span>Finding your consoles…</span></div>
        : consoles.length ? <div className="rp-consoles">{consoles.map(item => <article className={`rp-console ${item.power}`} key={item.id}>
          <div className="rp-console-stage"><ConsoleIcon kind={item.kind} /></div>
          <div className="rp-console-body">
            <h3>{item.name}</h3>
            <p className="rp-console-kind">{item.kind}</p>
            <span className={`rp-power ${item.power}`}>{powerLabel[item.power]}</span>
            <button className="primary" disabled={item.power === 'off'} onClick={() => startStream(item)}><Gamepad2 />{item.power === 'sleeping' ? 'Wake and play' : 'Play'}</button>
          </div>
        </article>)}</div>
        : <div className="rp-empty"><span className="rp-icon"><MonitorPlay /></span><div><h3>No consoles found</h3><p>Sign in to your Xbox with this account and turn on remote features, then refresh.</p></div>
          <button className="secondary" disabled={Boolean(busy)} onClick={() => void refresh()}><RefreshCw />Refresh</button></div>}
    </section> : null}
    {setup}
  </main>;
}

/** The page's picture: a console sending its stream to a screen. It's drawn, so it needs no artwork and follows the accent color. */
function RemotePlayArt() {
  const accent = { stopColor: 'rgb(var(--accent-rgb))' };
  return <svg className="rp-art" viewBox="0 0 440 260" aria-hidden="true">
    <defs>
      <radialGradient id="rp-halo"><stop offset="0" style={accent} stopOpacity=".55" /><stop offset="1" style={accent} stopOpacity="0" /></radialGradient>
      <linearGradient id="rp-body" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3a4048" /><stop offset=".55" stopColor="#1a1e23" /><stop offset="1" stopColor="#0d0f12" /></linearGradient>
      <linearGradient id="rp-display" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style={accent} stopOpacity=".8" /><stop offset=".62" stopColor="#14181d" /><stop offset="1" stopColor="#0b0d10" /></linearGradient>
    </defs>
    <ellipse cx="86" cy="244" rx="58" ry="7" className="rp-art-shadow" />
    <ellipse cx="318" cy="224" rx="70" ry="6" className="rp-art-shadow" />
    <ellipse cx="86" cy="46" rx="74" ry="32" fill="url(#rp-halo)" />
    <path d="M46 52H126V226Q126 238 114 238H58Q46 238 46 226Z" fill="url(#rp-body)" className="rp-art-edge" />
    <ellipse cx="86" cy="52" rx="40" ry="10" className="rp-art-top" />
    <ellipse cx="86" cy="52" rx="30" ry="6.5" className="rp-art-vent" />
    <circle cx="62" cy="76" r="3.2" className="rp-art-led" />
    <rect x="58" y="214" width="12" height="4" rx="1" className="rp-art-port" />
    <g className="rp-art-signal"><circle cx="150" cy="140" r="4.5" /><path d="M159.9 130.1A14 14 0 0 1 159.9 149.9" /><path d="M169.8 120.2A28 28 0 0 1 169.8 159.8" /><path d="M179.7 110.3A42 42 0 0 1 179.7 169.7" /></g>
    <rect x="214" y="64" width="208" height="130" rx="12" className="rp-art-frame" />
    <rect x="224" y="74" width="188" height="110" rx="6" fill="url(#rp-display)" />
    <path d="M224 160L262 128L290 150L330 112L376 150L412 126V178Q412 184 406 184H230Q224 184 224 178Z" className="rp-art-hills" />
    <circle cx="318" cy="124" r="22" className="rp-art-play" />
    <path d="M311 113L330 124L311 135Z" className="rp-art-play-icon" />
    <rect x="306" y="194" width="24" height="20" className="rp-art-stand" />
    <rect x="278" y="212" width="80" height="8" rx="4" className="rp-art-base" />
  </svg>;
}

export type ConsoleModel = 'series-x' | 'series-s' | 'one' | 'one-s' | 'one-x';
/** Which drawing a console gets, from the model name Remote Play reports ("Xbox Series S", "Xbox One X"...). */
export function consoleModel(kind: string): ConsoleModel {
  const name = kind.toLowerCase();
  if (name.includes('series s')) return 'series-s';
  if (name.includes('one x')) return 'one-x';
  if (name.includes('one s')) return 'one-s';
  if (name.includes('one')) return 'one';
  return 'series-x';
}

const oneSDots = [0, 1, 2].flatMap(row => Array.from({ length: 9 }, (_, column) => [80 + column * 5.5 + 9 - row * 3.5, 49 + row * 3.5] as const));

/** A drawing of the console's model, so each card shows which Xbox it is. Its light follows the power state. */
function ConsoleIcon({ kind }: { kind: string }) {
  const model = consoleModel(kind);
  return <svg className={`rp-model ${model}`} viewBox="0 0 160 110" aria-hidden="true">
    {model === 'series-x' ? <>
      <ellipse cx="80" cy="102" rx="32" ry="4" className="rp-m-shadow" />
      <path d="M58 20H102V93Q102 99 96 99H64Q58 99 58 93Z" className="rp-m-black" />
      <ellipse cx="80" cy="20" rx="22" ry="5.5" className="rp-m-black-top" />
      <ellipse cx="80" cy="20" rx="16" ry="3.4" className="rp-m-vent" />
      <circle cx="66" cy="31" r="2" className="rp-m-led" />
    </> : model === 'series-s' ? <>
      <ellipse cx="80" cy="94" rx="60" ry="4.5" className="rp-m-shadow" />
      <path d="M36 42H140L126 58H22Z" className="rp-m-white-top" />
      <path d="M126 58L140 42V72L126 88Z" className="rp-m-white-side" />
      <rect x="22" y="58" width="104" height="30" rx="2.5" className="rp-m-white-front" />
      <ellipse cx="104" cy="50" rx="17" ry="5.6" className="rp-m-s-vent" />
      <ellipse cx="104" cy="50" rx="11" ry="3.4" className="rp-m-s-ring" />
      <circle cx="33" cy="66" r="2" className="rp-m-led" />
    </> : model === 'one' ? <>
      <ellipse cx="78" cy="96" rx="62" ry="4.5" className="rp-m-shadow" />
      <path d="M30 40H142L128 56H16Z" className="rp-m-black-top" />
      <path d="M88 40H142L128 56H74Z" className="rp-m-one-vent" />
      {Array.from({ length: 10 }, (_, index) => <path key={index} d={`M${91 + index * 5.2} 41L${77 + index * 5.2} 55`} className="rp-m-stripe" />)}
      <path d="M128 56L142 40V72L128 88Z" className="rp-m-black-side" />
      <rect x="16" y="56" width="112" height="32" rx="2" className="rp-m-black" />
      <rect x="16" y="56" width="58" height="32" className="rp-m-gloss" />
      <path d="M22 64H66" className="rp-m-groove" />
      <circle cx="118" cy="64" r="2.4" className="rp-m-led" />
    </> : <>
      <ellipse cx="80" cy="92" rx="60" ry="4" className="rp-m-shadow" />
      <path d="M34 46H140L128 58H22Z" className={model === 'one-s' ? 'rp-m-white-top' : 'rp-m-black-top'} />
      <path d={model === 'one-s' ? 'M128 58L140 46V66L128 78Z' : 'M128 58L140 46V68L128 80Z'} className={model === 'one-s' ? 'rp-m-white-side' : 'rp-m-black-side'} />
      <rect x="22" y="58" width="106" height={model === 'one-s' ? 20 : 22} rx="2" className={model === 'one-s' ? 'rp-m-white-front' : 'rp-m-black'} />
      {model === 'one-s' ? oneSDots.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r=".9" className="rp-m-dot" />) : <path d="M26 74H124" className="rp-m-groove" />}
      <rect x="26" y={model === 'one-s' ? 78 : 80} width="98" height="3.5" className="rp-m-foot" />
      <circle cx="118" cy="66" r="2" className="rp-m-led" />
    </>}
  </svg>;
}

const powerLabel: Record<RemotePlayConsole['power'], string> = { on: 'On', sleeping: 'Sleeping', off: 'Off · turn it on or choose Sleep', unknown: 'Ready' };

function RemoteStage({ live }: { live: Live }) {
  const stage = useRef<HTMLDivElement>(null), video = useRef<HTMLVideoElement>(null), back = useRef<HTMLButtonElement>(null);
  const [touch, setTouch] = useState(() => { try { return localStorage.getItem(touchKey) === 'on'; } catch { return false; } });
  const [full, setFull] = useState(false);
  useEffect(() => { live.stream.attach(video.current); return () => live.stream.attach(null); }, [live.stream]);
  // Leaving the page gives the controller back to Nexus K; the stream keeps playing.
  useEffect(() => { state.shown = true; capture(true); return () => { state.shown = false; capture(false); }; }, []);
  useEffect(() => { state.touch = touch; try { localStorage.setItem(touchKey, touch ? 'on' : 'off'); } catch { /* This session only. */ } }, [touch]);
  useEffect(() => {
    const change = () => setFull(document.fullscreenElement === stage.current);
    const key = (event: KeyboardEvent) => { if (event.key === 'F11') { event.preventDefault(); toggleFull(); } };
    document.addEventListener('fullscreenchange', change); window.addEventListener('keydown', key);
    return () => { document.removeEventListener('fullscreenchange', change); window.removeEventListener('keydown', key); if (document.fullscreenElement === stage.current) void document.exitFullscreen().catch(() => undefined); };
  }, []);
  const paused = live.status === 'playing' && !live.captured;
  useEffect(() => { if (paused) back.current?.focus(); }, [paused]);
  function toggleFull() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void stage.current?.requestFullscreen().catch(() => undefined);
  }
  return <main className="page remote-play-page streaming">
    <div className="remote-play-toolbar">
      <h1><MonitorPlay />{live.console.name}</h1>
      <button className="secondary" onClick={toggleFull}><Maximize />Full screen</button>
      <button className="secondary" aria-pressed={touch} onClick={() => setTouch(value => !value)}><Hand />Touch</button>
      <button className="secondary" onClick={stopStream}><Square />Disconnect</button>
    </div>
    <div className={`remote-play-stage${full ? ' full' : ''}`} ref={stage}>
      <video ref={video} playsInline muted onClick={() => capture(true)} />
      {touch && live.status === 'playing' && live.captured ? <TouchController /> : null}
      {live.status !== 'playing' ? <StreamCover live={live} /> : null}
      {paused ? <div className="remote-play-cover paused">
        <Gamepad2 /><h2>Your controller is in Nexus K</h2><p>The game keeps running. Go back to it when you are ready.</p>
        <div className="remote-play-cover-actions">
          <button ref={back} className="primary" onClick={() => capture(true)}><Gamepad2 />Back to game</button>
          {full ? <button className="secondary" onClick={toggleFull}><Minimize />Exit full screen</button> : null}
          <button className="secondary" onClick={stopStream}><Square />Disconnect</button>
        </div>
      </div> : null}
    </div>
  </main>;
}

// Shown until the console's picture arrives. If it does not, says what the connection is doing.
function StreamCover({ live }: { live: Live }) {
  const [details, setDetails] = useState<string>();
  useEffect(() => {
    setDetails(undefined);
    if (live.status !== 'waiting') return;
    let cancelled = false, timer = 0;
    const update = async () => { const text = await live.stream.details(); if (cancelled) return; setDetails(text); timer = window.setTimeout(() => void update(), 2000); };
    timer = window.setTimeout(() => void update(), 15_000);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [live.status, live.stream]);
  if (!details) return <div className="remote-play-cover"><LoaderCircle className="spin" /><span>{live.status === 'starting' ? `Waking up ${live.console.name}…` : live.status === 'waiting' ? `Connected. Waiting for the picture from ${live.console.name}…` : 'Connecting…'}</span></div>;
  return <div className="remote-play-cover">
    <MonitorPlay /><h2>No picture from {live.console.name} yet</h2>
    <p>Nexus K is connected, but your console has not sent its picture. Copy these details to share them.</p>
    <pre className="remote-play-details">{details}</pre>
    <div className="remote-play-cover-actions">
      <button className="secondary" onClick={() => void navigator.clipboard.writeText(details).catch(() => undefined)}><Copy />Copy details</button>
      <button className="secondary" onClick={stopStream}><Square />Disconnect</button>
    </div>
  </div>;
}

// The on-screen controller. It plays as one more controller alongside any real ones.
function TouchController() {
  useEffect(() => () => { Object.assign(touchPad, NEUTRAL); }, []);
  const shoulder = 'touch-control shoulder';
  return <div className="remote-touch" onPointerDown={event => event.stopPropagation()}>
    <TouchButton label="LT" className={`${shoulder} lt`} trigger="lt" /><TouchButton label="LB" className={`${shoulder} lb`} bit={BUTTON.lb} />
    <TouchButton label="RT" className={`${shoulder} rt`} trigger="rt" /><TouchButton label="RB" className={`${shoulder} rb`} bit={BUTTON.rb} />
    <TouchButton label="⧉" className="touch-control small view" bit={BUTTON.view} /><TouchButton label="Xbox" className="touch-control guide" bit={BUTTON.guide} />
    <TouchButton label="≡" className="touch-control small menu" bit={BUTTON.menu} />
    <TouchStick side="left" />
    <TouchButton label="▲" className="touch-control pad up" bit={BUTTON.up} /><TouchButton label="▼" className="touch-control pad down" bit={BUTTON.down} />
    <TouchButton label="◀" className="touch-control pad left" bit={BUTTON.left} /><TouchButton label="▶" className="touch-control pad right" bit={BUTTON.right} />
    <TouchStick side="right" />
    <TouchButton label="Y" className="touch-control face y" bit={BUTTON.y} /><TouchButton label="X" className="touch-control face x" bit={BUTTON.x} />
    <TouchButton label="B" className="touch-control face b" bit={BUTTON.b} /><TouchButton label="A" className="touch-control face a" bit={BUTTON.a} />
  </div>;
}

function TouchButton({ label, className, bit = 0, trigger }: { label: string; className: string; bit?: number; trigger?: 'lt' | 'rt' }) {
  const pointers = useRef(new Set<number>());
  const [held, setHeld] = useState(false);
  const set = (down: boolean) => {
    if (trigger) touchPad[trigger] = down ? 1 : 0; else touchPad.buttons = down ? touchPad.buttons | bit : touchPad.buttons & ~bit;
    setHeld(down);
  };
  const up = (event: ReactPointerEvent) => { if (pointers.current.delete(event.pointerId) && !pointers.current.size) set(false); };
  useEffect(() => () => { if (trigger) touchPad[trigger] = 0; else touchPad.buttons &= ~bit; }, []);
  return <button type="button" tabIndex={-1} data-gamepad-skip className={`${className}${held ? ' held' : ''}`}
    onPointerDown={event => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); pointers.current.add(event.pointerId); set(true); }}
    onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>{label}</button>;
}

function TouchStick({ side }: { side: 'left' | 'right' }) {
  const knob = useRef<HTMLSpanElement>(null), pointer = useRef<number | undefined>(undefined), moved = useRef(false);
  const [x, y, thumb] = side === 'left' ? ['lx', 'ly', BUTTON.l3] as const : ['rx', 'ry', BUTTON.r3] as const;
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerId !== pointer.current) return;
    const rect = event.currentTarget.getBoundingClientRect(), radius = rect.width / 2;
    let dx = (event.clientX - rect.left - radius) / radius, dy = (event.clientY - rect.top - radius) / radius;
    const length = Math.hypot(dx, dy);
    if (length > 1) { dx /= length; dy /= length; }
    if (length > 0.25) moved.current = true;
    touchPad[x] = dx; touchPad[y] = dy;
    if (knob.current) knob.current.style.transform = `translate(calc(-50% + ${(dx * 70).toFixed(1)}%), calc(-50% + ${(dy * 70).toFixed(1)}%))`;
  };
  const release = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerId !== pointer.current) return;
    pointer.current = undefined; touchPad[x] = 0; touchPad[y] = 0;
    if (knob.current) knob.current.style.transform = '';
    // A tap without moving clicks the stick (L3 or R3).
    if (!moved.current && event.type === 'pointerup') { touchPad.buttons |= thumb; window.setTimeout(() => { touchPad.buttons &= ~thumb; }, 90); }
  };
  useEffect(() => () => { touchPad[x] = 0; touchPad[y] = 0; }, []);
  return <div className={`touch-stick ${side}`} data-gamepad-skip
    onPointerDown={event => { if (pointer.current !== undefined) return; event.preventDefault(); pointer.current = event.pointerId; moved.current = false; event.currentTarget.setPointerCapture(event.pointerId); move(event); }}
    onPointerMove={move} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}><span ref={knob} /></div>;
}
