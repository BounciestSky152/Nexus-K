import { useEffect, useId, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Copy, Gamepad2, Hand, LoaderCircle, LogIn, LogOut, Maximize, Minimize, MonitorPlay, Power, RefreshCw, Settings2, Square } from 'lucide-react';
import type { RemotePlayAccount, RemotePlayConsole } from '../shared/types';
import { BUTTON, mergePads, NEUTRAL, padState, type PadState } from './remote-play-protocol';
import { RemoteStream, type StreamStatus } from './remote-play-stream';
import { buttonName, connectedPads, usedPad, usePadFamily } from './gamepads';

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
  const pads = connectedPads().map(pad => { const read = padState(pad); if (read.buttons) usedPad(pad); return read; });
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

const chosenKey = 'xodus-nexus.remote-play-console';
const powerRank: Record<RemotePlayConsole['power'], number> = { on: 0, unknown: 1, sleeping: 2, off: 3 };
const powerLabel: Record<RemotePlayConsole['power'], string> = { on: 'On', sleeping: 'Asleep', off: 'Off', unknown: 'Ready' };
const powerNote: Record<RemotePlayConsole['power'], string> = {
  on: 'On and ready. Press Play to stream it to this screen.',
  unknown: 'Ready to connect. Press Play to stream it to this screen.',
  sleeping: 'Asleep. Press Play and Nexus K wakes it up first.',
  off: 'Turned off. Turn it on, or choose Sleep in its power options so Nexus K can wake it.',
};
/** The console the page shows: the one picked last if it's still listed, otherwise the one readiest to play. */
function preferredConsole(consoles: RemotePlayConsole[], chosen?: string): RemotePlayConsole | undefined {
  let saved = chosen;
  if (!saved) try { saved = localStorage.getItem(chosenKey) ?? undefined; } catch { /* Nothing saved. */ }
  return consoles.find(item => item.id === saved) ?? [...consoles].sort((a, b) => powerRank[a.power] - powerRank[b.power])[0];
}

export function RemotePlayPage({ toast }: { toast: (value: Toast) => void }) {
  const live = useSyncExternalStore(subscribe, () => state.live), pad = usePadFamily();
  const [account, setAccount] = useState<RemotePlayAccount>();
  const [consoles, setConsoles] = useState<RemotePlayConsole[]>();
  const [chosen, setChosen] = useState<string>();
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
  if (!account) return <main className="page remote-play-page"><div className="remote-play-loading"><LoaderCircle className="spin" /><span>Loading Remote Play…</span></div></main>;
  const selected = consoles?.length ? preferredConsole(consoles, chosen) : undefined;
  function choose(item: RemotePlayConsole) { setChosen(item.id); try { localStorage.setItem(chosenKey, item.id); } catch { /* Kept for this visit. */ } }
  function play(item: RemotePlayConsole) { choose(item); startStream(item); }
  const ready = consoles?.filter(item => item.power !== 'off').length ?? 0;
  const who = account.gamertag;
  const accountChip = account.signedIn ? <div className="rp-account">
    <span className="rp-avatar" aria-hidden="true">{(who ?? '?').slice(0, 1).toUpperCase()}</span>
    <span className="rp-account-name">{who ?? 'Signed in'}</span>
    <button type="button" disabled={Boolean(busy)} onClick={() => void signOut()}><LogOut />Sign out</button>
  </div> : null;
  const refreshButton = (primary: boolean) => <button className={primary ? 'primary rp-play' : 'secondary hm-glass'} data-gamepad-initial={primary || undefined} disabled={Boolean(busy)} onClick={() => void refresh()}>
    <RefreshCw className={busy === 'refresh' ? 'spin' : undefined} />Refresh</button>;
  let stage: ReactNode;
  if (!account.signedIn) stage = <section className="rp-stage intro" aria-labelledby="rp-title">
    <div className="rp-stage-copy">
      <span className="overline">Remote Play</span>
      <h1 id="rp-title">Play your Xbox from here</h1>
      <p className="rp-note">Sign in with the Microsoft account your console uses. Nexus K finds your consoles and streams them right into this window.</p>
      <div className="rp-actions"><button className="primary rp-play" data-gamepad-initial disabled={busy === 'sign-in'} onClick={() => void signIn()}>{busy === 'sign-in' ? <LoaderCircle className="spin" /> : <LogIn />}Sign in</button></div>
    </div>
    <div className="rp-visual"><ConsoleLineup /></div>
  </section>;
  else if (!consoles) stage = <section className="rp-stage loading" aria-busy="true" aria-labelledby="rp-title">
    <div className="rp-stage-copy">
      <span className="overline">Remote Play</span>
      <h1 id="rp-title">Finding your consoles…</h1>
      <p className="rp-note">Asking Xbox which consoles {who ?? 'this account'} can play.</p>
    </div>
    <div className="rp-visual"><ConsoleRender kind="Xbox Series X" power="off" large /></div>
    {accountChip}
  </section>;
  else if (!selected) stage = <section className="rp-stage empty" aria-labelledby="rp-title">
    <div className="rp-stage-copy">
      <span className="overline">Remote Play</span>
      <h1 id="rp-title">No consoles found</h1>
      <p className="rp-note">Sign in to your Xbox as {who ?? 'this account'} and turn on remote features, then refresh.</p>
      <div className="rp-actions">{refreshButton(true)}</div>
    </div>
    <div className="rp-visual"><ConsoleRender kind="Xbox Series X" power="off" large /></div>
    {accountChip}
  </section>;
  else stage = <section className={`rp-stage ${selected.power}`} aria-labelledby="rp-title">
    <div className="rp-stage-copy">
      <span className="overline">Remote Play</span>
      <h1 id="rp-title">{selected.name}</h1>
      <div className="rp-meta"><span>{selected.kind}</span><span className={`rp-status ${selected.power}`}>{powerLabel[selected.power]}</span></div>
      <p className="rp-note">{powerNote[selected.power]}</p>
      <div className="rp-actions">
        <button className="primary rp-play" data-gamepad-initial disabled={selected.power === 'off'} onClick={() => play(selected)}><Gamepad2 />{selected.power === 'sleeping' ? 'Wake and play' : 'Play'}</button>
        {refreshButton(false)}
      </div>
    </div>
    <div className="rp-visual"><ConsoleRender key={selected.id} kind={selected.kind} power={selected.power} large /></div>
    {accountChip}
  </section>;
  return <main className="page remote-play-page">
    {stage}
    {consoles && consoles.length > 1 ? <section className="rp-picker" aria-label="Your consoles">
      <div className="section-title"><h2>Your consoles</h2><span className="rp-count">{consoles.length} consoles · {ready} ready to play</span></div>
      <div className="rp-picker-row" role="radiogroup" aria-label="Console to show">{consoles.map(item =>
        <button type="button" role="radio" aria-checked={item.id === selected?.id} className={`rp-pick ${item.power}`} key={item.id}
          onClick={() => choose(item)} onDoubleClick={() => { if (item.power !== 'off') play(item); }}>
          <ConsoleRender kind={item.kind} power={item.power} />
          <span className="rp-pick-text"><strong>{item.name}</strong><small>{item.kind}</small></span>
          <span className={`rp-status ${item.power}`}>{powerLabel[item.power]}</span>
        </button>)}</div>
    </section> : null}
    <section className="rp-setup" aria-labelledby="rp-setup-title">
      <h2 className="rp-setup-head" id="rp-setup-title">Before you play</h2>
      <ol className="rp-steps">
        <li><span className="rp-step-icon"><Settings2 /></span><div><h3>Turn on remote features</h3><p>On your Xbox: Settings › Devices &amp; connections › Remote features › Enable remote features.</p></div></li>
        <li><span className="rp-step-icon"><Power /></span><div><h3>Let it wake from sleep</h3><p>In Settings › General › Power options, choose Sleep so Nexus K can turn your console on.</p></div></li>
        <li><span className="rp-step-icon"><Gamepad2 /></span><div><h3>Controller or touch</h3><p>Play with an Xbox, DualShock 4 or DualSense controller, or the on-screen touch controls. Press {buttonName(pad, 'view')} and {buttonName(pad, 'menu')} together to get back to Nexus K.</p></div></li>
      </ol>
    </section>
  </main>;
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

type ConsoleSpec = { w: number; d: number; h: number; tone: 'black' | 'white' };
/** Each model's real size in millimetres (width, depth, height), sitting the way it usually does. */
const consoleSpecs: Record<ConsoleModel, ConsoleSpec> = {
  'series-x': { w: 151, d: 151, h: 301, tone: 'black' },
  'series-s': { w: 275, d: 151, h: 64, tone: 'white' },
  one: { w: 333, d: 274, h: 80, tone: 'black' },
  'one-s': { w: 295, d: 230, h: 64, tone: 'white' },
  'one-x': { w: 300, d: 240, h: 60, tone: 'black' },
};
const K = 0.866; // cos 30°, for an isometric three-quarter view
const tenth = (value: number) => Math.round(value * 10) / 10;
/** Where a point on the console lands on screen: x along its width, y along its depth (front at y = depth), z up. */
const at = (x: number, y: number, z: number) => `${tenth((x - y) * K)},${tenth((x + y) / 2 - z)}`;
// Each face is drawn flat in millimetres and projected, so vents, slots and lights land where they belong.
// A mirrored face is the console's reflection in the floor.
const topFace = ({ h }: ConsoleSpec) => `matrix(${K} .5 ${-K} .5 0 ${-h})`;
const frontFace = ({ d }: ConsoleSpec, mirrored = false) => `matrix(${K} .5 0 ${mirrored ? 1 : -1} ${tenth(-d * K)} ${d / 2})`;
const sideFace = ({ w }: ConsoleSpec, mirrored = false) => `matrix(${-K} .5 0 ${mirrored ? 1 : -1} ${tenth(w * K)} ${w / 2})`;
const steps = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step);

/** Each model's vents, slots, ports and power light on its top, front and side (front faces run left to right, bottom up). */
function consoleFaces(model: ConsoleModel, url: (name: string) => string, lit: boolean): { top: ReactNode; front: ReactNode; side: ReactNode } {
  const light = (cx: number, cy: number, r: number) => <>
    <circle cx={cx} cy={cy} r={tenth(r * 1.9)} className="rp-r-button" />
    <circle cx={cx} cy={cy} r={r} className="rp-r-led" filter={lit ? url('glow') : undefined} />
  </>;
  const vent = (cx: number, cy: number, r: number, core: string) => <>
    <circle cx={cx} cy={cy} r={r + 4} className="rp-r-lip" />
    <circle cx={cx} cy={cy} r={r} fill={core} />
    <circle cx={cx} cy={cy} r={r} fill={url('grille')} />
    <circle cx={cx} cy={cy} r={r} className="rp-r-ring" />
  </>;
  switch (model) {
    case 'series-s': return {
      top: vent(203, 75.5, 52, 'var(--rp-vent)'),
      front: <><rect width="275" height="3" className="rp-r-gap" />{light(22, 38, 2.8)}<rect x="38" y="35.5" width="12" height="5" rx="1.5" className="rp-r-port" /><circle cx="254" cy="38" r="3" className="rp-r-button" /></>,
      side: <rect width="151" height="3" className="rp-r-gap" />,
    };
    case 'one': return {
      top: <><rect x="150" width="183" height="274" fill={url('gloss')} />{steps(12, 138, 7).map(x => <rect key={x} x={x} y="12" width="3.4" height="250" className="rp-r-stripe" />)}</>,
      front: <><rect x="150" width="183" height="80" fill={url('gloss')} opacity=".5" /><rect x="22" y="50" width="112" height="2.6" rx="1.3" className="rp-r-slot" />{light(298, 46, 3.6)}</>,
      side: <>{steps(12, 132, 7).map(x => <rect key={x} x={x} y="12" width="3.4" height="56" className="rp-r-stripe" />)}</>,
    };
    case 'one-s': return {
      top: <rect x="14" y="14" width="98" height="202" fill={url('dots')} />,
      front: <><rect width="295" height="3" className="rp-r-gap" /><rect x="24" y="36" width="122" height="2.4" rx="1.2" className="rp-r-slot" /><circle cx="246" cy="37" r="2.2" className="rp-r-button" />{light(268, 37, 2.6)}</>,
      side: <rect width="230" height="3" className="rp-r-gap" />,
    };
    case 'one-x': return {
      top: <>{steps(152, 284, 6).map(x => <rect key={x} x={x} y="14" width="3" height="78" className="rp-r-stripe" />)}</>,
      front: <><rect width="300" height="9" className="rp-r-base" /><rect y="9" width="300" height="1" className="rp-r-crease" /><rect x="24" y="34" width="122" height="2.4" rx="1.2" className="rp-r-slot" /><circle cx="176" cy="35" r="2" className="rp-r-button" />{light(274, 35, 2.5)}</>,
      side: <><rect width="240" height="9" className="rp-r-base" /><rect y="9" width="240" height="1" className="rp-r-crease" /></>,
    };
    default: return {
      top: vent(75.5, 75.5, 61, url('core')),
      front: <>{light(22, 279, 3.2)}<rect x="15" y="15" width="13" height="5" rx="1.5" className="rp-r-port" /><circle cx="133" cy="17.5" r="3" className="rp-r-button" /></>,
      side: null,
    };
  }
}

type ConsolePower = RemotePlayConsole['power'];
/** One console drawn to scale in a three-quarter view, standing on the floor at (0, 0) of its group, with a soft reflection when it's big. Its lights follow the power state. */
function ConsoleShape({ kind, power, large, x = 0, y = 0 }: { kind: string; power: ConsolePower; large: boolean; x?: number; y?: number }) {
  const uid = `rp${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const id = (name: string) => `${uid}-${name}`, url = (name: string) => `url(#${uid}-${name})`;
  const model = consoleModel(kind), spec = consoleSpecs[model], { w, d, h } = spec;
  const faces = consoleFaces(model, url, power !== 'off');
  const floor = [at(0, 0, 0), at(w, 0, 0), at(w, d, 0), at(0, d, 0)].join(' ');
  const sides = (mirrored: boolean) => <>
    <g transform={frontFace(spec, mirrored)} mask={mirrored ? url('fade') : undefined}><rect width={w} height={h} fill={url('front')} />{faces.front}</g>
    <g transform={sideFace(spec, mirrored)} mask={mirrored ? url('fade') : undefined}><rect width={d} height={h} fill={url('side')} />{faces.side}</g>
  </>;
  return <g className={`rp-shape ${model} ${spec.tone} ${power}`} transform={x || y ? `translate(${x} ${y})` : undefined}>
    <defs>
      <linearGradient id={id('top')} x1="0" y1="0" x2="1" y2="1"><stop offset="0" className="rp-r-top-a" /><stop offset="1" className="rp-r-top-b" /></linearGradient>
      <linearGradient id={id('front')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="rp-r-front-b" /><stop offset="1" className="rp-r-front-a" /></linearGradient>
      <linearGradient id={id('side')} x1="0" y1="0" x2="1" y2="0"><stop offset="0" className="rp-r-side-a" /><stop offset="1" className="rp-r-side-b" /></linearGradient>
      <linearGradient id={id('gloss')} x1="0" y1="0" x2="1" y2="1"><stop offset="0" className="rp-r-gloss-a" /><stop offset=".45" className="rp-r-gloss-b" /><stop offset="1" className="rp-r-gloss-c" /></linearGradient>
      <radialGradient id={id('core')}><stop offset="0" className="rp-r-core-a" /><stop offset=".72" className="rp-r-core-b" /><stop offset="1" className="rp-r-core-c" /></radialGradient>
      <pattern id={id('grille')} width="4.6" height="4.6" patternUnits="userSpaceOnUse"><path d="M0 0h4.6v4.6H0zM1 2.3a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0z" fillRule="evenodd" className="rp-r-grille" /></pattern>
      <pattern id={id('dots')} width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="3.5" cy="3.5" r="1.7" className="rp-r-dot" /></pattern>
      <linearGradient id={id('fade-fill')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="rp-r-fade-a" /><stop offset=".6" className="rp-r-fade-b" /></linearGradient>
      <mask id={id('fade')} maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill={url('fade-fill')} /></mask>
      <filter id={id('soft')} x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation={large ? 12 : 5} /></filter>
      <filter id={id('contact')} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation={large ? 3 : 1.5} /></filter>
      <filter id={id('glow')} x="-300%" y="-300%" width="700%" height="700%"><feGaussianBlur stdDeviation="2.4" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
    </defs>
    <g transform={`translate(${tenth(-(w - d) * K / 2)} ${-(w + d) / 2})`}>
      <polygon points={floor} className="rp-r-shadow" filter={url('soft')} transform="translate(0 7)" />
      <polygon points={floor} className="rp-r-contact" filter={url('contact')} />
      {large ? sides(true) : null}
      {sides(false)}
      <g transform={topFace(spec)}><rect width={w} height={d} fill={url('top')} />{faces.top}</g>
      <polyline points={[at(0, d, h), at(w, d, h), at(w, 0, h)].join(' ')} className="rp-r-edge" />
      <polyline points={[at(w, d, 0), at(w, d, h)].join(' ')} className="rp-r-edge rim" />
    </g>
  </g>;
}

/** A console on its own: small for the picker, or big on the stage with room for its reflection. */
function ConsoleRender({ kind, power, large = false }: { kind: string; power: ConsolePower; large?: boolean }) {
  const { w, d, h } = consoleSpecs[consoleModel(kind)];
  const half = (w + d) * K / 2, height = h + (w + d) / 2;
  // Big drawings get a frame of at least the same size, so a flat console stays in proportion with a tall one.
  const bigWidth = Math.max(2 * half + 120, 560), bigHeight = Math.max(height + 130, 470);
  const frame = large ? [-bigWidth / 2, 120 - bigHeight, bigWidth, bigHeight] : [-half - 14, -height - 10, 2 * half + 28, height + 28];
  return <svg className={`rp-render ${consoleModel(kind)} ${power}`} viewBox={frame.map(Math.round).join(' ')} preserveAspectRatio={large ? 'xMidYMax meet' : 'xMidYMid meet'} aria-hidden="true">
    <ConsoleShape kind={kind} power={power} large={large} />
  </svg>;
}

/** A Series X and a Series S side by side, to the same scale, for the signed-out stage. */
function ConsoleLineup() {
  return <svg className="rp-render lineup" viewBox="-345 -490 680 660" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
    <ConsoleShape kind="Xbox Series X" power="on" large x={178} y={-12} />
    <ConsoleShape kind="Xbox Series S" power="unknown" large x={-140} y={30} />
  </svg>;
}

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
  if (!details) return <div className="remote-play-cover"><LoaderCircle className="spin" /><span>{live.status === 'starting' ? live.console.power === 'on' ? `Connecting to ${live.console.name}…` : `Waking up ${live.console.name}…` : live.status === 'waiting' ? `Connected. Waiting for the picture from ${live.console.name}…` : 'Connecting…'}</span></div>;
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
