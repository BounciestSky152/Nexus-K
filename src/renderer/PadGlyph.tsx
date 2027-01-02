import type { ReactElement } from 'react';
import { buttonName, usePadFamily, type HintButton } from './gamepads';

const XBOX: Record<HintButton, string> = { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', view: '⧉', menu: '≡' };
// The Steam Deck labels its bumpers L1 and R1; View and Menu carry the same marks as on Xbox.
const DECK: Record<HintButton, string> = { ...XBOX, lb: 'L1', rb: 'R1' };
// PlayStation's face buttons, drawn so they look the same in every font.
const SHAPES: Partial<Record<HintButton, ReactElement>> = {
  a: <path d="M3.6 3.6l6.8 6.8m0-6.8l-6.8 6.8" />,
  b: <circle cx="7" cy="7" r="4.3" />,
  x: <rect x="3" y="3" width="8" height="8" rx="0.8" />,
  y: <path d="M7 2.4l4.9 8.4H2.1z" />,
};

/** What a button shows on the controller in use: a letter, PlayStation's shape, or the matching key. */
export function PadSymbol({ button }: { button: HintButton }) {
  const pad = usePadFamily();
  const shape = pad === 'dualshock' || pad === 'dualsense' ? SHAPES[button] : undefined;
  if (!shape) return <>{pad === 'xbox' ? XBOX[button] : pad === 'deck' ? DECK[button] : buttonName(pad, button)}</>;
  return <svg className="pad-symbol" viewBox="0 0 14 14" role="img" aria-label={buttonName(pad, button)}>{shape}</svg>;
}

/** A controller button chip for button hints, matching the controller in use (or a key cap for the keyboard). */
export function PadGlyph({ button, hidden }: { button: HintButton; hidden?: boolean }) {
  const pad = usePadFamily();
  const face = button === 'a' || button === 'b' || button === 'x' || button === 'y';
  const look = pad === 'dualshock' || pad === 'dualsense' ? ' ps' : pad === 'deck' ? ' deck' : pad === 'keyboard' ? ' key' : '';
  return <kbd className={`${face ? `pad-${button}` : 'pad-shoulder'}${look}`} aria-hidden={hidden || undefined}><PadSymbol button={button} /></kbd>;
}
