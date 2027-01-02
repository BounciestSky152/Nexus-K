import { useEffect, useState } from 'react';

/**
 * Handheld mode: a controller- and touch-first launcher for handhelds such as the Steam Deck.
 * Pages become tabs along the top that LB and RB switch, a button guide runs along the bottom,
 * the whole launcher is scaled to the screen, and text fields open an on-screen keyboard.
 * Mouse and keyboard keep working. Saved on this device, like Appearance.
 */
export type Layout = 'desktop' | 'handheld';
export type LayoutPreference = Layout | 'auto';
export const layouts: [LayoutPreference, string][] = [['auto', 'Auto'], ['handheld', 'Handheld'], ['desktop', 'Desktop']];
const layoutKey = 'xodus-nexus.layout';
const storageOf = (storage?: Storage) => storage ?? window.localStorage;
/** A known handheld, or Steam's Gaming Mode; the main process checks. */
function handheldDevice(): boolean {
  try { return window.launcher?.isHandheldDevice?.() === true; } catch { return false; }
}

export function readLayoutPreference(storage?: Storage): LayoutPreference {
  try { const value = storageOf(storage).getItem(layoutKey); return value === 'handheld' || value === 'desktop' ? value : 'auto'; } catch { return 'auto'; }
}
/** Auto is Handheld on a handheld and in Gaming Mode, otherwise Desktop. */
export function readLayout(storage?: Storage, device = handheldDevice()): Layout {
  const preference = readLayoutPreference(storage);
  return preference === 'auto' ? device ? 'handheld' : 'desktop' : preference;
}

/** Scales the launcher to show about as much as a 940 by 600 window would, on any screen. */
export function handheldZoom(width: number, height: number): number {
  if (!(width > 0 && height > 0)) return 1;
  return Math.round(Math.max(1, Math.min(3, height / 600, width / 940)) * 100) / 100;
}
const scaleProperties = ['--hh-zoom', '--hh-vw', '--hh-vh'];
let resizeListening = false;
function applyScale(root: HTMLElement): void {
  const zoom = handheldZoom(window.innerWidth, window.innerHeight);
  // CSS zoom also scales vw and vh, so the stylesheet sizes by these instead.
  root.style.setProperty('--hh-zoom', String(zoom));
  root.style.setProperty('--hh-vw', `${window.innerWidth / zoom}px`);
  root.style.setProperty('--hh-vh', `${window.innerHeight / zoom}px`);
}
export function applyLayout(layout: Layout, root: HTMLElement = document.documentElement): void {
  if (layout !== 'handheld') { delete root.dataset.layout; scaleProperties.forEach(name => root.style.removeProperty(name)); return; }
  root.dataset.layout = 'handheld';
  applyScale(root);
  if (!resizeListening) { resizeListening = true; window.addEventListener('resize', () => { if (root.dataset.layout === 'handheld') applyScale(root); }); }
}
/** The handheld scale, to turn screen positions (mouse events, element rectangles) into page lengths. */
export function viewportZoom(root: HTMLElement | undefined = typeof document === 'undefined' ? undefined : document.documentElement): number {
  const zoom = Number(root?.style.getPropertyValue('--hh-zoom'));
  return root?.dataset.layout === 'handheld' && zoom > 0 ? zoom : 1;
}
export function saveLayout(preference: LayoutPreference, storage?: Storage): void {
  try { storageOf(storage).setItem(layoutKey, preference); } catch { /* Applies for this session only. */ }
  applyLayout(preference === 'auto' ? handheldDevice() ? 'handheld' : 'desktop' : preference);
  window.dispatchEvent(new Event('xodus-layout'));
}
/** The launcher and overlay windows; the overlay draws its own Handheld look. */
export function applySavedLayout(): void {
  applyLayout(readLayout());
  window.addEventListener('storage', event => { if (event.key === layoutKey) { applyLayout(readLayout()); window.dispatchEvent(new Event('xodus-layout')); } });
}
/** The layout in use, Auto resolved. */
export function useLayout(): Layout {
  const [layout, setLayout] = useState(() => readLayout());
  useEffect(() => { const sync = () => setLayout(readLayout()); window.addEventListener('xodus-layout', sync); return () => window.removeEventListener('xodus-layout', sync); }, []);
  return layout;
}
/** The choice in Settings, Auto included. */
export function useLayoutPreference(): LayoutPreference {
  const [preference, setPreference] = useState(() => readLayoutPreference());
  useEffect(() => { const sync = () => setPreference(readLayoutPreference()); window.addEventListener('xodus-layout', sync); return () => window.removeEventListener('xodus-layout', sync); }, []);
  return preference;
}

export type PadCommand = 'back' | 'search';
/** The handheld guide's touch buttons do what the same controller button does. */
export function padCommand(command: PadCommand): void {
  window.dispatchEvent(new CustomEvent<PadCommand>('xodus-pad-command', { detail: command }));
}

type Field = HTMLInputElement | HTMLTextAreaElement;
const textTypes = new Set(['', 'text', 'search', 'email', 'url', 'password', 'tel', 'number']);
/** Text fields the on-screen keyboard can type into. */
export function typeableField(element: EventTarget | null): element is Field {
  if (typeof HTMLElement === 'undefined' || !(element instanceof HTMLElement)) return false;
  if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
  return element instanceof HTMLInputElement && textTypes.has(element.type) && !element.readOnly && !element.disabled;
}

/** Types one key the way a real key press would, so React's controlled fields see the change. */
export function typeInto(field: Pick<Field, 'value' | 'dispatchEvent'> & Partial<Pick<Field, 'selectionStart' | 'selectionEnd' | 'setSelectionRange'>>, key: string): void {
  const value = field.value;
  let start = value.length, end = value.length;
  try { start = field.selectionStart ?? value.length; end = field.selectionEnd ?? start; } catch { /* Number fields have no caret: type at the end. */ }
  const erase = key === 'Backspace';
  const from = erase && start === end ? Math.max(0, start - 1) : start;
  const next = value.slice(0, from) + (erase ? '' : key) + value.slice(end);
  // The prototype's setter bypasses React's value tracker, so the input event counts as a change.
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set;
  if (setter) setter.call(field, next); else field.value = next;
  try { field.setSelectionRange?.(from + (erase ? 0 : key.length), from + (erase ? 0 : key.length)); } catch { /* No caret to move. */ }
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

type BatteryState = { level: number; charging: boolean; chargingTime: number } & EventTarget;
/** The battery, for the button guide's corner; nothing on a computer without one. */
export function useBattery(): { level: number; charging: boolean } | undefined {
  const [battery, setBattery] = useState<{ level: number; charging: boolean }>();
  useEffect(() => {
    let state: BatteryState | undefined, stopped = false;
    // A computer without a battery reports a full one that is charging and done.
    const update = () => { if (state) setBattery(state.charging && state.level >= 1 && state.chargingTime === 0 ? undefined : { level: state.level, charging: state.charging }); };
    void (navigator as Navigator & { getBattery?: () => Promise<BatteryState> }).getBattery?.().then(value => {
      if (stopped) return;
      state = value; update();
      value.addEventListener('levelchange', update); value.addEventListener('chargingchange', update);
    }).catch(() => {});
    return () => { stopped = true; state?.removeEventListener('levelchange', update); state?.removeEventListener('chargingchange', update); };
  }, []);
  return battery;
}
