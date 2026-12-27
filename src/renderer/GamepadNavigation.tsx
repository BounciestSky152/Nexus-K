import { useEffect, useRef, useState } from 'react';
import { installGamepadNavigation } from './gamepad-navigation';
import { useLayout } from './handheld';

export function GamepadNavigation({ back, page, release }: { back: () => void; page: (delta: number) => void; release?: () => void }) {
  const callbacks = useRef({ back, page, release }); callbacks.current = { back, page, release };
  const [active, setActive] = useState(false);
  const handheld = useLayout() === 'handheld';
  useEffect(() => installGamepadNavigation(window, {
    mode: setActive, back: () => callbacks.current.back(), page: delta => callbacks.current.page(delta), release: () => callbacks.current.release?.(),
  }), []);
  // Handheld mode docks its own button guide at the bottom instead.
  return active && !handheld ? <div className="gamepad-hints" aria-label="Gamepad controls">
    <span>D-pad / L stick: Move</span><span>A: Select</span><span>B: Back</span><span>X: Options</span><span>Y: Search</span>
    <span>LB / RB: Pages</span><span>R stick: Scroll</span><span>Steam + X: Keyboard</span>
  </div> : null;
}
