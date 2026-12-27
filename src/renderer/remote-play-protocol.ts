// Xbox Remote Play's input channel: binary reports of controller state and video frame timing, and
// the console's rumble reports. Layout as in the MIT-licensed xbox-xcloud-player project.

/** One controller in Xbox terms: Xbox button bits, sticks -1..1 with down positive (as the Gamepad API), triggers 0..1. */
export interface PadState { buttons: number; lx: number; ly: number; rx: number; ry: number; lt: number; rt: number }
export const NEUTRAL: Readonly<PadState> = Object.freeze({ buttons: 0, lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0 });

/** Xbox button bits. */
export const BUTTON = {
  guide: 2, menu: 4, view: 8, a: 16, b: 32, x: 64, y: 128,
  up: 256, down: 512, left: 1024, right: 2048, lb: 4096, rb: 8192, l3: 16384, r3: 32768,
} as const;

// Standard Gamepad API button index → Xbox button bit.
const STANDARD: [number, number][] = [
  [0, BUTTON.a], [1, BUTTON.b], [2, BUTTON.x], [3, BUTTON.y], [4, BUTTON.lb], [5, BUTTON.rb], [8, BUTTON.view], [9, BUTTON.menu],
  [10, BUTTON.l3], [11, BUTTON.r3], [12, BUTTON.up], [13, BUTTON.down], [14, BUTTON.left], [15, BUTTON.right], [16, BUTTON.guide],
];
// Xbox button bit → the report's "physicality" bit, which says which controls are in use.
const PHYSICALITY: [number, number][] = [
  [BUTTON.up, 0x1], [BUTTON.down, 0x2], [BUTTON.left, 0x4], [BUTTON.right, 0x8], [BUTTON.menu, 0x10], [BUTTON.view, 0x20],
  [BUTTON.l3, 0x40], [BUTTON.r3, 0x80], [BUTTON.lb, 0x100], [BUTTON.rb, 0x200], [BUTTON.guide, 0x400],
  [BUTTON.a, 0x1000], [BUTTON.b, 0x2000], [BUTTON.x, 0x4000], [BUTTON.y, 0x8000],
];

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, Number.isFinite(value) ? value : 0));

/** A standard-mapping gamepad's state. */
export function padState(pad: { buttons: readonly { pressed: boolean; value: number }[]; axes: readonly number[] }): PadState {
  let buttons = 0;
  for (const [index, bit] of STANDARD) if (pad.buttons[index]?.pressed) buttons |= bit;
  const axis = (index: number) => clamp(pad.axes[index] ?? 0, -1, 1);
  const trigger = (index: number) => clamp(pad.buttons[index]?.value ?? 0, 0, 1);
  return { buttons, lx: axis(0), ly: axis(1), rx: axis(2), ry: axis(3), lt: trigger(6), rt: trigger(7) };
}

/** Several controllers (and the touch controller) playing as one: any button, the strongest stick and trigger. */
export function mergePads(pads: readonly PadState[]): PadState {
  const strongest = (key: 'lx' | 'ly' | 'rx' | 'ry') => pads.reduce((best, pad) => Math.abs(pad[key]) > Math.abs(best) ? pad[key] : best, 0);
  return {
    buttons: pads.reduce((bits, pad) => bits | pad.buttons, 0), lx: strongest('lx'), ly: strongest('ly'), rx: strongest('rx'), ry: strongest('ry'),
    lt: Math.max(0, ...pads.map(pad => pad.lt)), rt: Math.max(0, ...pads.map(pad => pad.rt)),
  };
}

const REPORT = { metadata: 1, gamepad: 2, clientMetadata: 8, vibration: 128 } as const;
const HEADER = 14;

/** When the page showed a video frame; Xbox uses these to measure the stream's latency. */
export interface FrameTiming { serverDataKey: number; firstFramePacketArrivalTimeMs: number; frameSubmittedTimeMs: number; frameDecodedTimeMs: number; frameRenderedTimeMs: number }

function header(view: DataView, type: number, sequence: number, now: number): void {
  view.setUint16(0, type, true);
  view.setUint32(2, sequence, true);
  view.setFloat64(6, now, true);
}

/** The first report on the input channel: how many touch points the client has. */
export function clientMetadataReport(sequence: number, now: number, maxTouchPoints = 0): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(HEADER + 1));
  header(view, REPORT.clientMetadata, sequence, now);
  view.setUint8(HEADER, clamp(maxTouchPoints, 0, 255));
  return view.buffer;
}

const axis = (value: number) => Math.trunc(clamp(value, -1, 1) * 32767);
const trigger = (value: number) => Math.trunc(clamp(value, 0, 1) * 65535);

function physicality(pad: PadState): number {
  let bits = 0;
  for (const [button, bit] of PHYSICALITY) if (pad.buttons & button) bits |= bit;
  if (pad.lt) bits |= 0x10000;
  if (pad.rt) bits |= 0x20000;
  if (pad.lx || pad.ly) bits |= 0xc0000;
  if (pad.rx || pad.ry) bits |= 0x300000;
  return bits;
}

/** A report of controller states and frame timings. */
export function inputReport(sequence: number, now: number, pads: readonly { index: number; state: PadState }[], timings: readonly FrameTiming[] = []): ArrayBuffer {
  let type = 0, size = HEADER;
  if (timings.length) { type |= REPORT.metadata; size += 1 + 28 * timings.length; }
  if (pads.length) { type |= REPORT.gamepad; size += 1 + 23 * pads.length; }
  const view = new DataView(new ArrayBuffer(size));
  header(view, type, sequence, now);
  let offset = HEADER;
  if (timings.length) {
    view.setUint8(offset++, timings.length);
    for (const timing of timings) {
      [timing.serverDataKey, timing.firstFramePacketArrivalTimeMs, timing.frameSubmittedTimeMs, timing.frameDecodedTimeMs, timing.frameRenderedTimeMs, now, now]
        .forEach((value, index) => view.setUint32(offset + index * 4, Math.max(0, Math.floor(Number.isFinite(value) ? value : 0)) % 4294967296, true));
      offset += 28;
    }
  }
  if (pads.length) {
    view.setUint8(offset++, pads.length);
    for (const { index, state } of pads) {
      view.setUint8(offset, index);
      view.setUint16(offset + 1, state.buttons & 0xffff, true);
      view.setInt16(offset + 3, axis(state.lx), true);
      view.setInt16(offset + 5, axis(-state.ly), true);
      view.setInt16(offset + 7, axis(state.rx), true);
      view.setInt16(offset + 9, axis(-state.ry), true);
      view.setUint16(offset + 11, trigger(state.lt), true);
      view.setUint16(offset + 13, trigger(state.rt), true);
      view.setUint32(offset + 15, physicality(state), true);
      view.setUint32(offset + 19, 0, true);
      offset += 23;
    }
  }
  return view.buffer;
}

export interface Rumble { pad: number; strong: number; weak: number; leftTrigger: number; rightTrigger: number; duration: number; delay: number; repeat: number }

/** The console's rumble report, if this is one. */
export function rumbleReport(data: ArrayBuffer): Rumble | undefined {
  if (data.byteLength < 13) return undefined;
  const view = new DataView(data);
  if (view.getUint8(0) !== REPORT.vibration) return undefined;
  const percent = (offset: number) => Math.min(1, view.getUint8(offset) / 100);
  return { pad: view.getUint8(3), strong: percent(4), weak: percent(5), leftTrigger: percent(6), rightTrigger: percent(7), duration: view.getUint16(8, true), delay: view.getUint16(10, true), repeat: view.getUint8(12) };
}
