// The controllers Nexus K reads, always in the Gamepad API's standard layout. Chromium maps Xbox,
// DualShock 4 and DualSense controllers itself; a Sony controller it does not know (a newer model, or one
// behind an adapter) is read here from Linux's own layout, so it works all the same. Also tracks which kind
// of controller was used last, so button hints can show ✕ ○ □ △ instead of A B X Y, the Steam Deck's own
// buttons on a Deck, or keys when Handheld mode is driven from a keyboard.
import { useSyncExternalStore } from 'react';

export type PadFamily = 'xbox' | 'dualshock' | 'dualsense' | 'deck' | 'keyboard';
type Button = { pressed: boolean; value: number };
/** A controller in the standard layout: buttons 0–16 and the two sticks on axes 0–3. */
export interface Pad { id: string; index: number; buttons: readonly Button[]; axes: readonly number[] }
type Source = Pad & { connected: boolean; mapping: string };

const sony = (id: string) => /vendor:\s*054c\b/i.test(id) || /dualsense|dualshock|playstation/i.test(id);

/** Running on a Steam Deck (the main process reads the firmware). */
export function onSteamDeck(): boolean {
  try { return typeof window !== 'undefined' && window.launcher?.isSteamDeck?.() === true; } catch { return false; }
}

/** Chromium names a controller like "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)". */
export function padFamily(id: string, steamDeck = onSteamDeck()): PadFamily {
  // The Deck's own controls: "Steam Deck" on their own, or Steam's virtual controller (Valve, 28de) on a Deck.
  if (/steam deck/i.test(id) || (steamDeck && /vendor:\s*28de\b/i.test(id))) return 'deck';
  if (!sony(id)) return 'xbox';
  // DualShock 4 (both models) and its USB adapter; everything newer from Sony is DualSense-like.
  return /dualshock|product:\s*(?:05c4|09cc|0ba0)\b/i.test(id) ? 'dualshock' : 'dualsense';
}

const RELEASED: Button = { pressed: false, value: 0 };
const press = (on: boolean): Button => on ? { pressed: true, value: 1 } : RELEASED;

/**
 * A Sony controller in Linux's layout (hid-playstation, hid-sony): ✕ ○ △ □ L1 R1 L2 R2 Create Options PS L3 R3,
 * the sticks on axes 0, 1, 3 and 4, the triggers' travel on 2 and 5 and the D-pad on 6 and 7.
 */
function linuxSony(pad: Source): Pad | null {
  if (pad.buttons.length < 13 || pad.axes.length < 6) return null;
  const button = (index: number) => pad.buttons[index] ?? RELEASED;
  const axis = (index: number) => Number.isFinite(pad.axes[index]) ? Math.max(-1, Math.min(1, pad.axes[index])) : 0;
  // A trigger counts from when its button reports down; its travel (-1 to 1) says how far.
  const trigger = (index: number, travel: number): Button => button(index).pressed ? { pressed: true, value: Math.max(0.05, (axis(travel) + 1) / 2) } : RELEASED;
  const hat = (index: number, sign: number) => press(axis(index) * sign > 0.5);
  return {
    id: pad.id, index: pad.index, axes: [axis(0), axis(1), axis(3), axis(4)],
    buttons: [button(0), button(1), button(3), button(2), button(4), button(5), trigger(6, 2), trigger(7, 5), button(8), button(9),
      button(11), button(12), hat(7, -1), hat(7, 1), hat(6, -1), hat(6, 1), button(10)],
  };
}

/** The connected controllers Nexus K can read, in the standard layout. */
export function readPads(source: readonly (Source | null)[]): Pad[] {
  return source.flatMap(pad => {
    if (!pad?.connected) return [];
    if (pad.mapping === 'standard') return [pad];
    const mapped = sony(pad.id) ? linuxSony(pad) : null;
    return mapped ? [mapped] : [];
  });
}

/** This window's controllers. */
export const connectedPads = (): Pad[] => readPads(typeof navigator === 'undefined' ? [] : [...navigator.getGamepads?.() ?? []]);

let family: PadFamily = 'xbox';
const listeners = new Set<() => void>();
function setFamily(next: PadFamily): void {
  if (next === family) return;
  family = next;
  listeners.forEach(listener => listener());
}
/** A controller was just used: hints follow its kind. */
export function usedPad(pad: { id: string }): void { setFamily(padFamily(pad.id)); }
/** Handheld mode was just driven from the keyboard: hints show keys. */
export function usedKeyboard(): void { setFamily('keyboard'); }
const connected = (event: GamepadEvent) => usedPad(event.gamepad);
function subscribe(listener: () => void): () => void {
  if (!listeners.size) {
    const first = connectedPads()[0];
    if (first) family = padFamily(first.id);
    else if (family === 'xbox' && onSteamDeck()) family = 'deck';
    window.addEventListener('gamepadconnected', connected);
  }
  listeners.add(listener);
  return () => { listeners.delete(listener); if (!listeners.size) window.removeEventListener('gamepadconnected', connected); };
}
/** The kind of controller used last. */
export const usePadFamily = (): PadFamily => useSyncExternalStore(subscribe, () => family, () => 'xbox');

export type HintButton = 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'view' | 'menu';
const NAMES: Record<PadFamily, Record<HintButton, string>> = {
  xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', view: 'View', menu: 'Menu' },
  dualshock: { a: 'Cross', b: 'Circle', x: 'Square', y: 'Triangle', lb: 'L1', rb: 'R1', view: 'Share', menu: 'Options' },
  dualsense: { a: 'Cross', b: 'Circle', x: 'Square', y: 'Triangle', lb: 'L1', rb: 'R1', view: 'Create', menu: 'Options' },
  deck: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'L1', rb: 'R1', view: 'View', menu: 'Menu' },
  // The keys Handheld mode reads like these buttons (see keyAction in gamepad-navigation).
  keyboard: { a: 'Enter', b: 'Esc', x: 'O', y: 'F', lb: 'Q', rb: 'E', view: 'View', menu: 'Menu' },
};
/** A button's name on the controller in use, for text such as "Press View and Menu". */
export const buttonName = (pad: PadFamily, button: HintButton) => NAMES[pad][button];
