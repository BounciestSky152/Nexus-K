import { describe, expect, it } from 'vitest';
import { enterDirection, type Entered } from './debug-code';
import type { Direction } from './gamepad-navigation';

const enter = (directions: Direction[], gap = 200, armed = (_index: number) => true) => {
  let entered: Entered = [], matched = false, at = 0;
  directions.forEach((direction, index) => { at += gap; const result = enterDirection(entered, direction, at, armed(index)); entered = result.entered; matched ||= result.matched; });
  return matched;
};

describe('the debug code', () => {
  it('opens on Up, Down, Up, Left, Right, Left, even after other presses', () => {
    expect(enter(['up', 'down', 'up', 'left', 'right', 'left'])).toBe(true);
    expect(enter(['down', 'down', 'up', 'down', 'up', 'left', 'right', 'left'])).toBe(true);
  });
  it('needs the exact order, entered within a few seconds', () => {
    expect(enter(['up', 'down', 'up', 'right', 'left', 'left'])).toBe(false);
    expect(enter(['up', 'down', 'up', 'left', 'right'])).toBe(false);
    expect(enter(['up', 'down', 'up', 'left', 'right', 'left'], 1200)).toBe(false);
  });
  it('counts when it starts on Settings, even if its presses move off it', () => {
    expect(enter(['up', 'down', 'up', 'left', 'right', 'left'], 200, index => index < 4)).toBe(true);
    expect(enter(['up', 'down', 'up', 'left', 'right', 'left'], 200, index => index > 0)).toBe(false);
  });
});
