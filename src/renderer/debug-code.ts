// Settings' hidden debug menu opens with Up, Down, Up, Left, Right, Left, entered with the arrow keys
// or a controller's D-pad or stick.
import { useEffect, useRef } from 'react';
import type { Direction } from './gamepad-navigation';
import { typeableField } from './handheld';

export const debugCode: readonly Direction[] = ['up', 'down', 'up', 'left', 'right', 'left'];
/** The whole code has to be entered within this long. */
const CODE_MS = 5000;

export type Entered = readonly { direction: Direction; at: number; armed: boolean }[];
/** Adds one press; `matched` when the latest presses spell the code and the first of them was `armed` (made where the
 * code counts). A match starts over. */
export function enterDirection(entered: Entered, direction: Direction, at: number, armed = true, code: readonly Direction[] = debugCode): { entered: Entered; matched: boolean } {
  const next = [...entered.filter(item => at - item.at <= CODE_MS), { direction, at, armed }].slice(-code.length);
  const matched = next.length === code.length && next[0].armed && next.every((item, index) => item.direction === code[index]);
  return { entered: matched ? [] : next, matched };
}

const arrows: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
/** Calls `onMatch` when the debug code is entered on the keyboard or a controller, starting while `armed()` is true. */
export function useDebugCode(armed: () => boolean, onMatch: () => void): void {
  const callbacks = useRef({ armed, onMatch });
  callbacks.current = { armed, onMatch };
  useEffect(() => {
    let entered: Entered = [];
    const push = (direction: Direction) => {
      const result = enterDirection(entered, direction, performance.now(), callbacks.current.armed());
      entered = result.entered;
      if (result.matched) callbacks.current.onMatch();
    };
    // Arrow keys in a text field move the caret; they don't count.
    const key = (event: KeyboardEvent) => { const direction = arrows[event.key]; if (direction && !event.repeat && !typeableField(event.target)) push(direction); };
    const pad = (event: Event) => { const direction = (event as CustomEvent<unknown>).detail; if (typeof direction === 'string' && direction in { up: 1, down: 1, left: 1, right: 1 }) push(direction as Direction); };
    window.addEventListener('keydown', key, true);
    window.addEventListener('xodus-pad-direction', pad);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('xodus-pad-direction', pad); };
  }, []);
}
