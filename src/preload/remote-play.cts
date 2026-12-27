// Remote Play's sandboxed preload. It exposes nothing to the page and has no launcher, Node or file
// access. It only adds Nexus K's on-screen touch controller to Microsoft's player.
import { webFrame } from 'electron';

// Runs in the page's main world before the page's own scripts, so the player finds the touch
// controller through navigator.getGamepads() like any other standard gamepad. The main process
// calls set(): `touch` shows the controller, `muted` hides physical controllers while Nexus K has
// focus, so a game never moves while the controller is driving the launcher.
function installTouchController(): void {
  type Button = { pressed: boolean; touched: boolean; value: number };
  type Styles = Partial<Record<keyof CSSStyleDeclaration, string>>;
  const page = window as typeof window & { __nexusTouchController?: { set(state: { touch: boolean; muted: boolean }): void } };
  if (page.__nexusTouchController) return;
  const buttons: Button[] = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  const axes = [0, 0, 0, 0];
  const pad = { id: 'Nexus K touch controller (STANDARD GAMEPAD)', index: 0, connected: false, mapping: 'standard', timestamp: performance.now(), buttons, axes, vibrationActuator: null };
  let muted = false;
  const native = Navigator.prototype.getGamepads;
  Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, writable: true, value: function getGamepads(this: Navigator) {
    const pads: (Gamepad | null)[] = muted ? [null, null, null, null] : Array.from(native.call(this));
    if (pad.connected) {
      let slot = pads.findIndex(item => !item);
      if (slot < 0) slot = pads.length;
      pad.index = slot;
      pads[slot] = pad as unknown as Gamepad;
    }
    return pads;
  } });
  const changed = () => { pad.timestamp = performance.now(); };
  const press = (index: number, down: boolean) => { Object.assign(buttons[index], { pressed: down, touched: down, value: down ? 1 : 0 }); changed(); };
  const announce = (type: string) => { const event = new Event(type); Object.defineProperty(event, 'gamepad', { value: pad }); window.dispatchEvent(event); };

  // Styles are set through the DOM, which a page's content security policy cannot block.
  const style = (element: HTMLElement, values: Styles) => { Object.assign(element.style, values); return element; };
  const idle = 'rgba(255,255,255,.13)', held = 'rgba(255,255,255,.42)';
  const control = (label: string, place: Styles, size: [string, string], round = true) => style(Object.assign(document.createElement('div'), { textContent: label }), {
    position: 'absolute', width: size[0], height: size[1], display: 'grid', placeItems: 'center', boxSizing: 'border-box',
    borderRadius: round ? '50%' : '3vmin', background: idle, border: '.35vmin solid rgba(255,255,255,.4)', color: 'rgba(255,255,255,.9)',
    font: '700 3.2vmin/1 system-ui, sans-serif', pointerEvents: 'auto', touchAction: 'none', userSelect: 'none', ...place,
  });
  const button = (label: string, index: number, place: Styles, size: [string, string] = ['10vmin', '10vmin'], round = true) => {
    const element = control(label, place, size, round), pointers = new Set<number>();
    const update = () => { press(index, pointers.size > 0); element.style.background = pointers.size ? held : idle; };
    element.addEventListener('pointerdown', event => { event.preventDefault(); element.setPointerCapture(event.pointerId); pointers.add(event.pointerId); update(); });
    const up = (event: PointerEvent) => { if (pointers.delete(event.pointerId)) update(); };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) element.addEventListener(type, up);
    return element;
  };
  const stick = (axis: number, thumb: number, place: Styles) => {
    const base = control('', place, ['24vmin', '24vmin']);
    const knob = control('', { left: '50%', top: '50%', transform: 'translate(-50%, -50%)', background: 'rgba(255,255,255,.3)', pointerEvents: 'none' }, ['10vmin', '10vmin']);
    base.append(knob);
    let pointer: number | undefined, moved = false;
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      const rect = base.getBoundingClientRect(), radius = rect.width / 2;
      let x = (event.clientX - rect.left - radius) / radius, y = (event.clientY - rect.top - radius) / radius;
      const length = Math.hypot(x, y);
      if (length > 1) { x /= length; y /= length; }
      if (length > 0.25) moved = true;
      axes[axis] = x; axes[axis + 1] = y; changed();
      knob.style.transform = `translate(calc(-50% + ${(x * 7).toFixed(2)}vmin), calc(-50% + ${(y * 7).toFixed(2)}vmin))`;
    };
    const release = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      pointer = undefined; axes[axis] = 0; axes[axis + 1] = 0; changed();
      knob.style.transform = 'translate(-50%, -50%)';
      // A tap without moving clicks the stick (L3 or R3).
      if (!moved && event.type === 'pointerup') { press(thumb, true); window.setTimeout(() => press(thumb, false), 90); }
    };
    base.addEventListener('pointerdown', event => { if (pointer !== undefined) return; event.preventDefault(); pointer = event.pointerId; moved = false; base.setPointerCapture(event.pointerId); move(event); });
    base.addEventListener('pointermove', move);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) base.addEventListener(type, release);
    return base;
  };
  let host: HTMLDivElement | undefined;
  const build = () => {
    host = style(document.createElement('div'), { position: 'fixed', inset: '0', zIndex: '2147483647', pointerEvents: 'none', userSelect: 'none', opacity: '.9' }) as HTMLDivElement;
    // The player never sees touches meant for the controller.
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove', 'touchend', 'mousedown', 'click', 'contextmenu']) host.addEventListener(type, event => event.stopPropagation());
    const shoulder: [string, string] = ['15vmin', '8vmin'];
    host.attachShadow({ mode: 'closed' }).append(
      button('LT', 6, { left: '4vmin', top: '5vmin' }, shoulder, false), button('LB', 4, { left: '4vmin', top: '15vmin' }, shoulder, false),
      button('RT', 7, { right: '4vmin', top: '5vmin' }, shoulder, false), button('RB', 5, { right: '4vmin', top: '15vmin' }, shoulder, false),
      button('⧉', 8, { left: 'calc(50% - 17vmin)', top: '5vmin' }, ['9vmin', '9vmin']), button('Xbox', 16, { left: 'calc(50% - 5vmin)', top: '4vmin' }),
      button('≡', 9, { left: 'calc(50% + 8vmin)', top: '5vmin' }, ['9vmin', '9vmin']),
      stick(0, 10, { left: '5vmin', bottom: '8vmin' }),
      button('▲', 12, { left: '40vmin', bottom: '22vmin' }, ['9vmin', '9vmin'], false), button('▼', 13, { left: '40vmin', bottom: '4vmin' }, ['9vmin', '9vmin'], false),
      button('◀', 14, { left: '31vmin', bottom: '13vmin' }, ['9vmin', '9vmin'], false), button('▶', 15, { left: '49vmin', bottom: '13vmin' }, ['9vmin', '9vmin'], false),
      stick(2, 11, { right: '41vmin', bottom: '3vmin' }),
      button('Y', 3, { right: '15vmin', bottom: '33vmin' }), button('X', 2, { right: '26vmin', bottom: '22vmin' }),
      button('B', 1, { right: '4vmin', bottom: '22vmin' }), button('A', 0, { right: '15vmin', bottom: '11vmin' }),
    );
    document.documentElement.append(host);
  };
  page.__nexusTouchController = {
    set(state) {
      muted = state.muted === true;
      const touch = state.touch === true;
      if (touch === pad.connected) return;
      if (touch) {
        if (!host?.isConnected) build();
        host!.style.display = '';
        pad.connected = true; changed(); announce('gamepadconnected');
      } else {
        buttons.forEach((_, index) => press(index, false)); axes.fill(0);
        pad.connected = false;
        if (host) host.style.display = 'none';
        announce('gamepaddisconnected');
      }
    },
  };
}

void webFrame.executeJavaScript(`(${installTouchController.toString()})();`);
