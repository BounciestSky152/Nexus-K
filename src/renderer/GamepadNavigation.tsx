import { useEffect, useRef, useState } from 'react';
import { installGamepadNavigation } from './gamepad-navigation';
import { buttonName, usePadFamily } from './gamepads';
import { useLayout } from './handheld';

export function GamepadNavigation({ back, page, release }: { back: () => void; page: (delta: number) => void; release?: () => void }) {
  const callbacks = useRef({ back, page, release }); callbacks.current = { back, page, release };
  const [active, setActive] = useState(false);
  const handheld = useLayout() === 'handheld', pad = usePadFamily(), name = (button: Parameters<typeof buttonName>[1]) => buttonName(pad, button);
  useEffect(() => installGamepadNavigation(window, {
    mode: setActive, back: () => callbacks.current.back(), page: delta => callbacks.current.page(delta), release: () => callbacks.current.release?.(),
  }), []);
  // Handheld mode docks its own button guide at the bottom instead.
  return active && !handheld ? <div className="gamepad-hints" aria-label="Gamepad controls">
    <span>D-pad / L stick: Move</span><span>{name('a')}: Select</span><span>{name('b')}: Back</span><span>{name('x')}: Options</span><span>{name('y')}: Search</span>
    <span>{name('lb')} / {name('rb')}: Pages</span><span>R stick: Scroll</span><span>Steam + X: Keyboard</span>
  </div> : null;
}
