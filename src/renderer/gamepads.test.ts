import { describe, expect, it } from 'vitest';
import { buttonName, padFamily, readPads } from './gamepads';

const button = (pressed: boolean, value = pressed ? 1 : 0) => ({ pressed, value });
const raw = (id: string, mapping: string, pressed: number[], axes: number[], count = 13) =>
  ({ id, index: 0, connected: true, mapping, axes, buttons: Array.from({ length: count }, (_, index) => button(pressed.includes(index))) });

describe('controllers', () => {
  it('tells Xbox, DualShock 4 and DualSense controllers apart by the name Chromium gives them', () => {
    expect(padFamily('Microsoft Xbox Series S|X Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)')).toBe('xbox');
    expect(padFamily('Steam Virtual Gamepad (STANDARD GAMEPAD Vendor: 28de Product: 11ff)')).toBe('xbox');
    expect(padFamily('Sony Interactive Entertainment Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')).toBe('dualshock');
    expect(padFamily('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 05c4)')).toBe('dualshock');
    expect(padFamily('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe('dualsense');
    expect(padFamily('Sony Interactive Entertainment DualSense Edge Wireless Controller (Vendor: 054c Product: 0df2)')).toBe('dualsense');
    expect(buttonName('dualsense', 'view')).toBe('Create');
    expect(buttonName('dualshock', 'view')).toBe('Share');
    expect(buttonName('xbox', 'a')).toBe('A');
  });

  it('reads a Sony controller Chromium does not map from Linux\u2019s layout, and skips other unknown controllers', () => {
    const id = 'Sony Interactive Entertainment DualSense Edge Wireless Controller (Vendor: 054c Product: 0df2)';
    // Linux: ✕ ○ △ □ L1 R1 L2 R2 Create Options PS L3 R3; axes LX LY L2 RX RY R2 hatX hatY.
    const [pad] = readPads([raw(id, '', [2, 3, 7, 10, 11], [0.5, -0.25, -1, 0.75, 1, 0, 1, -1])]);
    const down = pad.buttons.flatMap((entry, index) => entry.pressed ? [index] : []);
    // △ → 3, □ → 2, R2 → 7, PS → 16, L3 → 10, the hat's right and up → 15 and 12.
    expect(down).toEqual([2, 3, 7, 10, 12, 15, 16]);
    expect(pad.buttons[7].value).toBe(0.5);
    expect(pad.buttons[6]).toEqual({ pressed: false, value: 0 });
    expect(pad.axes).toEqual([0.5, -0.25, 0.75, 1]);

    const standard = raw('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 'standard', [0], [0, 0, 0, 0], 17);
    expect(readPads([standard, null, { ...standard, connected: false }, raw('Generic USB Joystick (Vendor: 0079 Product: 0006)', '', [0], [0, 0, 0, 0, 0, 0, 0, 0])]))
      .toEqual([standard]);
  });
});

describe('Steam Deck and keyboard button marks', () => {
  it('shows the Deck\'s own buttons for its controls, and only on a Deck for Steam\'s virtual controller', () => {
    expect(padFamily('Steam Deck (STANDARD GAMEPAD Vendor: 28de Product: 1205)', false)).toBe('deck');
    expect(padFamily('Microsoft X-Box 360 pad 0 (STANDARD GAMEPAD Vendor: 28de Product: 11ff)', true)).toBe('deck');
    expect(padFamily('Microsoft X-Box 360 pad 0 (STANDARD GAMEPAD Vendor: 28de Product: 11ff)', false)).toBe('xbox');
    expect(padFamily('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', true)).toBe('xbox');
    expect(padFamily('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', true)).toBe('dualsense');
  });
  it('names the Deck\'s bumpers L1 and R1 and the keys Handheld mode reads', () => {
    expect([buttonName('deck', 'a'), buttonName('deck', 'lb'), buttonName('deck', 'rb')]).toEqual(['A', 'L1', 'R1']);
    expect([buttonName('keyboard', 'a'), buttonName('keyboard', 'b'), buttonName('keyboard', 'lb'), buttonName('keyboard', 'rb')]).toEqual(['Enter', 'Esc', 'Q', 'E']);
  });
});
