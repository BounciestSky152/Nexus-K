import { readPads, usedKeyboard, usedPad } from './gamepads';

export type Direction = 'up' | 'down' | 'left' | 'right';
export type PadAction = Direction | 'accept' | 'back' | 'options' | 'search' | 'previous-page' | 'next-page' | 'context';
type Rect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
type Pad = { buttons: readonly { pressed: boolean; value: number }[]; axes: readonly number[] };
const directions: Direction[] = ['up', 'down', 'left', 'right'];
const pressed = (pad: Pad, index: number) => pad.buttons[index]?.pressed === true || pad.buttons[index]?.value > 0.5;
const axis = (pad: Pad, index: number) => Number.isFinite(pad.axes[index]) ? Math.max(-1, Math.min(1, pad.axes[index])) : 0;

// Handheld mode reads these keys like a controller's buttons, so a keyboard works it the same way.
// Esc (Back) is handled apart, after the page has had its own say.
const keyActions: Record<string, PadAction> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Enter: 'accept', Backspace: 'back', q: 'previous-page', e: 'next-page', o: 'options', f: 'search', '/': 'search',
};
const buttonInputs = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image']);
type KeyTarget = { tagName?: string; type?: string; isContentEditable?: boolean } | null;
/** A text field or editable text: it keeps every key. */
const typingTarget = (target: KeyTarget) => Boolean(target && (target.isContentEditable || target.tagName === 'TEXTAREA'
  || (target.tagName === 'INPUT' && target.type !== 'range' && !buttonInputs.has(target.type ?? 'text'))));
/** What a key does in Handheld mode: the same as the matching controller button. Nothing while typing. */
export function keyAction(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey' | 'isComposing'> & { target: EventTarget | KeyTarget | null }): PadAction | undefined {
  if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
  const target = event.target as KeyTarget;
  if (typingTarget(target)) return;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (event.shiftKey && key.length === 1) return;
  // A slider keeps Left and Right to change its value; Up and Down still move on.
  if (target?.tagName === 'INPUT' && target.type === 'range' && (key === 'ArrowLeft' || key === 'ArrowRight')) return;
  return keyActions[key];
}

export function padDirection(pad: Pad): Direction | undefined {
  if (pressed(pad, 12)) return 'up';
  if (pressed(pad, 13)) return 'down';
  if (pressed(pad, 14)) return 'left';
  if (pressed(pad, 15)) return 'right';
  const x = axis(pad, 0), y = axis(pad, 1);
  if (Math.max(Math.abs(x), Math.abs(y)) < 0.55) return;
  return Math.abs(y) >= Math.abs(x) ? y < 0 ? 'up' : 'down' : x < 0 ? 'left' : 'right';
}

/** Only directions repeat. Connections, focus changes and pointer handoffs must
 * pass through neutral before an action, never replay a held confirmation. */
export class PadInput {
  private armed = false;
  private previous: boolean[] = [];
  private direction?: Direction;
  private repeatAt = 0;
  reset() { this.armed = false; this.previous = []; this.direction = undefined; this.repeatAt = 0; }
  poll(pad: Pad, now: number): { action?: PadAction; scroll: number } {
    // B, A, X, LB, RB, Y, Menu (≡), which opens options like X does, and View (⧉, the old Back button), a right-click.
    const buttons = [1, 0, 2, 4, 5, 3, 9, 8].map(index => pressed(pad, index));
    const direction = padDirection(pad);
    const scroll = Math.abs(axis(pad, 3)) >= 0.3 ? axis(pad, 3) : 0;
    if (pressed(pad, 16)) { this.reset(); return { scroll: 0 }; } // Steam/Guide chords belong to Steam.
    if (!this.armed) {
      this.armed = !direction && !scroll && !buttons.some(Boolean);
      this.previous = buttons;
      return { scroll: 0 };
    }
    const edge = buttons.findIndex((value, index) => value && !this.previous[index]);
    this.previous = buttons;
    let action: PadAction | undefined;
    if (edge !== -1) action = (['back', 'accept', 'options', 'previous-page', 'next-page', 'search', 'options', 'context'] as const)[edge];
    if (direction !== this.direction) {
      this.direction = direction;
      this.repeatAt = now + 380;
      action ??= direction;
    } else if (direction && now >= this.repeatAt) {
      this.repeatAt = now + 120;
      action ??= direction;
    }
    return { action, scroll };
  }
}

export function navigationTarget<T>(from: Rect, targets: readonly { value: T; rect: Rect }[], direction: Direction, allowCornerOverlap = false): T | undefined {
  const horizontal = direction === 'left' || direction === 'right';
  const sign = direction === 'up' || direction === 'left' ? -1 : 1;
  const center = (rect: Rect) => horizontal ? (rect.left + rect.right) / 2 : (rect.top + rect.bottom) / 2;
  const cross = (rect: Rect) => horizontal ? (rect.top + rect.bottom) / 2 : (rect.left + rect.right) / 2;
  let best: T | undefined, score = Infinity;
  for (const { value, rect } of targets) {
    const forward = (center(rect) - center(from)) * sign;
    if (forward < 1) continue;
    // Stay in the directional beam. A nearby diagonal must never win over
    // the visible control in the same row/column, or cause a jump at an edge.
    const overlap = horizontal ? Math.min(rect.bottom, from.bottom) - Math.max(rect.top, from.top)
      : Math.min(rect.right, from.right) - Math.max(rect.left, from.left);
    const crossDistance = Math.abs(cross(rect) - cross(from));
    const crossSize = (r: Rect) => horizontal ? r.bottom - r.top : r.right - r.left;
    if (overlap <= 1 || (!allowCornerOverlap && crossDistance > Math.max(crossSize(from), crossSize(rect)) / 2)) continue;
    const distance = forward + crossDistance * 0.35;
    if (distance < score) { best = value; score = distance; }
  }
  return best;
}

type Options = { mode: (active: boolean) => void; back: () => void; page: (delta: number) => void; release?: () => void };
const controls = 'button,a[href],input:not([type="hidden"]),select,textarea,summary,[tabindex]';

export function revealDelta(top: number, bottom: number, viewTop: number, viewBottom: number): number {
  if (bottom - top > viewBottom - viewTop || top < viewTop) return top - viewTop;
  return bottom > viewBottom ? bottom - viewBottom : 0;
}

/** Renderer-only navigation. Never intercepts pointer/keyboard defaults, changes
 * Steam mappings, or sends gamepad events to another window/process. */
export function installGamepadNavigation(win: Window, options: Options): () => void {
  const doc = win.document;
  const inputs = new Map<string, PadInput>();
  const returns = new WeakMap<Element, HTMLElement>();
  const sidebarReturns = new WeakMap<Element, HTMLElement>();
  let active = false, stopped = false, frame = 0, previousTime = 0, releaseHeld = false;
  // Handheld mode driven from the keyboard: navigation stays on with no controller connected.
  let keyboardDriven = false;
  let scope: HTMLElement | Document = doc;
  let picker: HTMLElement | undefined;
  let escapeFromPad = false;
  let pendingDetail: { id: string; origin: HTMLElement; deadline: number } | undefined;
  let detailReturn: { id: string; origin: HTMLElement } | undefined;
  const visible = (element: HTMLElement) => {
    if (!element.isConnected || element.closest('[hidden],[inert],[aria-hidden="true"]') || !element.getClientRects().length) return false;
    const style = win.getComputedStyle(element);
    return style.visibility !== 'hidden' && style.visibility !== 'collapse' && style.display !== 'none';
  };
  const enabled = (element: HTMLElement) => visible(element) && !element.matches(':disabled,[aria-disabled="true"]');
  const candidates = (root: HTMLElement | Document) => [...root.querySelectorAll<HTMLElement>(controls)]
    .filter(element => enabled(element) && element.tabIndex >= 0 && !element.hasAttribute('data-gamepad-skip'));
  const currentScope = () => [...doc.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"],[role="alertdialog"][aria-modal="true"],[data-game-menu]')]
    .filter(visible).at(-1) ?? doc;
  const focused = () => doc.activeElement instanceof HTMLElement ? doc.activeElement : undefined;
  // A search pill is one control to the user; ring the pill, not the bare input inside it.
  const focusBox = (element: HTMLElement) => element.closest<HTMLElement>('[data-gamepad-card],.pill-search') ?? element;
  const scrollParent = (element: HTMLElement) => {
    let parent = element.parentElement;
    while (parent) {
      if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(win.getComputedStyle(parent).overflowY)) return parent;
      parent = parent.parentElement;
    }
  };
  const reveal = (element: HTMLElement) => {
    const box = focusBox(element), parent = scrollParent(box);
    if (!parent) return;
    const rect = box.getBoundingClientRect(), viewport = parent.getBoundingClientRect();
    const hints = doc.querySelector('.gamepad-hints')?.getBoundingClientRect();
    const bottomInset = parent.matches('.page-scroll') && hints ? Math.max(10, viewport.bottom - hints.top + 8) : 10;
    // Rectangles are in screen pixels and scroll offsets in page pixels, which differ while handheld mode scales the page.
    const zoom = (parent as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1;
    parent.scrollTop += revealDelta(rect.top, rect.bottom, viewport.top + parent.clientTop * zoom + 10, viewport.top + (parent.clientTop + parent.clientHeight) * zoom - bottomInset) / zoom;
  };
  const mark = () => {
    const element = active ? focused() : undefined;
    const target = element && !element.hasAttribute('data-gamepad-auto-select') ? focusBox(element) : undefined;
    doc.querySelectorAll('[data-gamepad-focus]').forEach(element => { if (element !== target) element.removeAttribute('data-gamepad-focus'); });
    if (target && !target.hasAttribute('data-gamepad-focus')) target.setAttribute('data-gamepad-focus', '');
  };
  const focus = (element: HTMLElement | undefined, select = false) => {
    if (!element || !enabled(element)) return;
    element.focus({ preventScroll: true });
    reveal(element);
    // Only explicitly reviewed, selection-only controls may act on focus.
    // Action buttons, recents, settings and downloads always require A.
    // Library cards select on focus; opening their game page requires A.
    if (select && active && scope === doc && element.hasAttribute('data-gamepad-auto-select') && element.getAttribute('data-gamepad-auto-select') !== 'focus' && currentScope() === doc) element.click();
    win.requestAnimationFrame(() => { if (!stopped && active && focused() === element && enabled(element)) reveal(element); });
    mark();
  };
  const initial = (root: HTMLElement | Document) => candidates(root).find(element => element.hasAttribute('data-gamepad-initial'))
    ?? candidates(root).find(element => element.hasAttribute('data-gamepad-cancel'))
    ?? candidates(root).find(element => element.matches('.sidebar .active, .handheld-tabs .active')) ?? candidates(root)[0];
  const ensureFocus = () => {
    const next = currentScope();
    if (next !== scope) {
      const previous = scope;
      scope = next;
      // A detail drawer is its own modal scope, so no inline-detail focus
      // request may survive it and swallow a quick reopen after B.
      if (pendingDetail && next instanceof HTMLElement && next.getAttribute('data-gamepad-detail') === pendingDetail.id) pendingDetail = undefined;
      const target = previous instanceof HTMLElement ? returns.get(previous) : undefined;
      const origin = focused();
      if (next instanceof HTMLElement && !returns.has(next)) {
        const restore = origin && origin !== doc.body && origin !== doc.documentElement ? origin : target;
        if (restore) returns.set(next, restore);
      }
      if (target && next.contains(target) && enabled(target)) focus(target);
      else if (!focused() || !next.contains(focused()!)) focus(initial(next));
    }
    if (pendingDetail && scope === doc) {
      const pending = pendingDetail;
      const detail = [...doc.querySelectorAll<HTMLElement>('[data-gamepad-detail]')]
        .find(element => element.getAttribute('data-gamepad-detail') === pending.id && visible(element));
      if (detail) {
        const play = detail.querySelector<HTMLElement>('[data-gamepad-play]');
        const target = play && enabled(play) ? play : candidates(detail)[0];
        pendingDetail = undefined;
        if (target) { detailReturn = pending; focus(target); }
      } else if (!pending.origin.isConnected || Date.now() >= pending.deadline) pendingDetail = undefined;
    }
    const element = focused();
    if (!element || !scope.contains(element) || !enabled(element) || !element.matches(controls)) focus(initial(scope));
    mark();
  };
  const setMode = (value: boolean) => {
    if (active === value) return;
    active = value;
    doc.documentElement.toggleAttribute('data-gamepad-navigation', value);
    options.mode(value);
    if (value) ensureFocus(); else mark();
  };
  const closePicker = (restore: boolean) => {
    if (!picker) return;
    const target = returns.get(picker);
    picker.remove(); picker = undefined;
    if (restore) focus(target);
  };
  const pointer = () => { pendingDetail = undefined; keyboardDriven = false; setMode(false); inputs.forEach(input => input.reset()); };
  const pointerMove = (event: PointerEvent) => { if (event.movementX || event.movementY) pointer(); };
  const handheld = () => doc.documentElement.dataset.layout === 'handheld';
  const streaming = () => doc.documentElement.dataset.remotePlay === 'captured';
  // Something of the page's own was open when Esc went down (a dialog, menu or popover): Esc is theirs.
  let escapeTaken = false;
  const keyboard = (event: KeyboardEvent) => {
    if (escapeFromPad) return;
    if (event.key === 'Escape') escapeTaken = Boolean(picker) || currentScope() !== doc || Boolean(doc.querySelector('[aria-expanded="true"]'));
    if (picker && event.key === 'Escape') { closePicker(true); event.stopImmediatePropagation(); pointer(); return; }
    // The touch keyboard and Remote Play's stream take keys as they are.
    const value = handheld() && !streaming() && !doc.querySelector('.touch-keyboard') ? keyAction(event) : undefined;
    const gallery = currentScope() instanceof HTMLElement && (currentScope() as HTMLElement).hasAttribute('data-gamepad-gallery');
    // A gallery turns its pictures with the arrow keys itself.
    if (!value || (gallery && directions.includes(value as Direction))) { pointer(); return; }
    event.preventDefault(); event.stopPropagation();
    keyboardDriven = true; setMode(true); usedKeyboard();
    action(value);
  };
  // Esc in Handheld mode: Back, like B, when nothing of the page's own used it.
  const escapeBack = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || escapeFromPad || escapeTaken || event.defaultPrevented || !handheld() || streaming()) return;
    if (typingTarget(event.target as KeyTarget) || doc.querySelector('.touch-keyboard')) return;
    keyboardDriven = true; setMode(true); usedKeyboard();
    back();
  };
  const blur = () => { pointer(); closePicker(false); };

  function selectPicker(select: HTMLSelectElement) {
    closePicker(false);
    const backdrop = doc.createElement('div');
    backdrop.className = 'gamepad-select-backdrop';
    const dialog = doc.createElement('section');
    dialog.className = 'gamepad-select-dialog';
    dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true');
    const title = doc.createElement('h2');
    title.textContent = select.getAttribute('aria-label') ?? select.labels?.[0]?.childNodes[0]?.textContent ?? 'Choose an option';
    dialog.setAttribute('aria-label', title.textContent);
    dialog.append(title);
    const choose = (value: string) => {
      if (select.isConnected && !select.disabled) {
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      closePicker(true);
    };
    for (const option of select.options) {
      if (option.hidden) continue;
      const button = doc.createElement('button');
      button.type = 'button'; button.textContent = option.label;
      button.disabled = option.disabled || Boolean(option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled);
      button.setAttribute('aria-pressed', String(option.selected));
      if (option.selected) button.setAttribute('data-gamepad-initial', '');
      button.addEventListener('click', () => choose(option.value));
      dialog.append(button);
    }
    const cancel = doc.createElement('button');
    cancel.type = 'button'; cancel.textContent = 'Cancel'; cancel.setAttribute('data-gamepad-cancel', '');
    cancel.addEventListener('click', () => closePicker(true));
    dialog.append(cancel); backdrop.append(dialog); doc.body.append(backdrop);
    backdrop.addEventListener('pointerdown', event => { if (event.target === backdrop) closePicker(false); });
    picker = backdrop; returns.set(backdrop, select); returns.set(dialog, select);
    scope = dialog; focus(initial(dialog));
  }

  const activate = () => {
    const element = focused();
    if (!element || !scope.contains(element) || !enabled(element) || pendingDetail) return;
    if (element instanceof HTMLSelectElement) selectPicker(element);
    else if (element.hasAttribute('data-gamepad-card-activate')) {
      // A on a Store card delegates only to its real, enabled action. Selection
      // on focus and ordinary pointer/keyboard clicks never start an install.
      const target = element.closest('[data-gamepad-card]')?.querySelector<HTMLElement>('[data-gamepad-card-action]');
      if (target && scope.contains(target) && enabled(target)) target.click();
    }
    else {
      const id = element.getAttribute('data-gamepad-detail-target');
      if (id) pendingDetail = { id, origin: element, deadline: Date.now() + 1500 };
      element.click();
    }
  };
  const pageFocus = () => {
    focused()?.blur();
    // React commits the new page asynchronously. Restore its active nav item
    // without selecting the old page again during fallback/return focus.
    win.requestAnimationFrame(() => { if (!stopped && active && currentScope() === doc) focus(initial(doc)); });
  };
  const back = () => {
    if (picker) { closePicker(true); return; }
    if (scope instanceof HTMLElement) {
      if (scope.hasAttribute('data-game-menu')) {
        escapeFromPad = true;
        try { win.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }
        finally { escapeFromPad = false; }
      } else {
        const cancel = scope.querySelector<HTMLElement>('[data-gamepad-cancel]');
        if (cancel && enabled(cancel)) cancel.click();
      }
      return; // Never act behind a modal or confirm a destructive action.
    }
    const detailBack = [...doc.querySelectorAll<HTMLElement>('[data-gamepad-detail-back]')].find(enabled);
    if (detailBack) { pendingDetail = undefined; detailReturn = undefined; detailBack.click(); return; }
    if (detailReturn && focused()?.closest('[data-gamepad-detail]')?.getAttribute('data-gamepad-detail') === detailReturn.id && enabled(detailReturn.origin)) {
      focus(detailReturn.origin); detailReturn = undefined; return;
    }
    options.back();
    pageFocus();
  };
  /** Y: the page's search field. Choosing it opens the on-screen keyboard in handheld mode. */
  const search = () => {
    if (picker || currentScope() !== doc) return;
    const field = [...doc.querySelectorAll<HTMLInputElement>('.page-scroll .pill-search input')].find(enabled);
    if (!field) return;
    focus(field);
    field.click();
  };
  const command = (event: Event) => {
    const value = (event as CustomEvent<unknown>).detail;
    if (value === 'back') back(); else if (value === 'search') search();
  };
  const action = (value: PadAction) => {
    ensureFocus();
    if (value === 'context') {
      // View works like a right-click on what is focused: the account button opens the account switcher.
      const element = focused();
      if (element) { const rect = element.getBoundingClientRect(); element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 })); }
      return;
    }
    if (directions.includes(value as Direction)) {
      const element = focused();
      if (element) {
        const direction = value as Direction;
        // The sidebar and page are separate navigation regions. Their controls
        // need not line up vertically, so enter the page explicitly instead of
        // applying the strict within-region directional beam across that gap.
        const enterPage = () => {
          const content = doc.querySelector<HTMLElement>('.page-scroll');
          if (content) {
            const targets = candidates(content);
            const grid = targets.filter(target => target.closest('[data-gamepad-grid]'));
            const shell = content.closest('.content-shell');
            const previous = shell ? sidebarReturns.get(shell) : undefined;
            const entry = previous && shell?.contains(previous) && enabled(previous) ? previous : targets.find(target => target.hasAttribute('data-gamepad-play'))
              ?? grid.find(target => target.closest('[data-gamepad-card]')?.classList.contains('selected'))
              ?? grid[0] ?? targets.find(target => target.closest('[data-gamepad-filters]')) ?? initial(content);
            focus(entry, true);
          }
        };
        if (scope === doc && direction === 'right' && element.closest('.sidebar')) { enterPage(); return; }
        const actionRow = direction === 'left' || direction === 'right' ? element.closest<HTMLElement>('[data-gamepad-action-row]') : undefined;
        const region = scope === doc ? actionRow ?? element.closest<HTMLElement>('[data-gamepad-grid],[data-gamepad-filters],[data-gamepad-library-header],[data-gamepad-library-footer],[data-gamepad-detail],.page-scroll,.topbar') ?? scope : scope;
        const choose = (root: HTMLElement | Document) => navigationTarget(focusBox(element).getBoundingClientRect(), candidates(root).filter(target => target !== element)
          .map(target => ({ value: target, rect: focusBox(target).getBoundingClientRect() })), direction, root === actionRow);
        let target = choose(region);
        const library = element.closest<HTMLElement>('.library-page');
        if (!target && !library && element.closest('.store-page') && region instanceof HTMLElement && region.hasAttribute('data-gamepad-grid') && (direction === 'up' || direction === 'down')) target = choose(scope);
        if (!target && library && region instanceof HTMLElement) {
          // Cross library rows explicitly, without diagonal drift into an
          // unrelated card or control. Sidebar exit is handled separately.
          let next: string | undefined;
          if (region.hasAttribute('data-gamepad-grid') && direction === 'up') next = '[data-gamepad-filters]';
          else if (region.hasAttribute('data-gamepad-grid') && direction === 'down') next = '[data-gamepad-library-footer]';
          else if (region.hasAttribute('data-gamepad-filters') && direction === 'up') next = '[data-gamepad-library-header]';
          else if (region.hasAttribute('data-gamepad-library-header') && direction === 'down') next = '[data-gamepad-filters]';
          else if ((region.hasAttribute('data-gamepad-filters') && direction === 'down') || (region.hasAttribute('data-gamepad-library-footer') && direction === 'up')) next = '[data-gamepad-grid]';
          const root = next ? library.querySelector<HTMLElement>(next) : undefined;
          if (root) {
            target = choose(root);
            // Header actions are right-aligned, while filters span the page.
            // A vertical region crossing may need a different column, but it
            // must not weaken the strict directional beam within a card grid.
            if (!target && (region.hasAttribute('data-gamepad-library-header') || root.hasAttribute('data-gamepad-library-header'))) {
              const rect = element.getBoundingClientRect(), x = (rect.left + rect.right) / 2;
              target = candidates(root).sort((a, b) => {
                const distance = (e: HTMLElement) => { const r = e.getBoundingClientRect(); return Math.abs((r.left + r.right) / 2 - x); };
                return distance(a) - distance(b);
              })[0];
            }
          }
          if (!target && direction === 'down' && region.hasAttribute('data-gamepad-grid')) {
            const parent = scrollParent(focusBox(element));
            if (parent) parent.scrollTop += Math.min(260, parent.clientHeight * 0.5);
          }
        }
        // Side-by-side panels marked data-gamepad-column (the overlay's game and friends columns) need not line up:
        // left and right cross to the nearest control in the next panel instead of stopping at the edge.
        const column = !target && scope === doc && (direction === 'left' || direction === 'right') ? element.closest<HTMLElement>('[data-gamepad-column]') : null;
        if (column) {
          const edge = column.getBoundingClientRect(), from = focusBox(element).getBoundingClientRect(), middle = (from.top + from.bottom) / 2;
          const beside = (other: HTMLElement) => { const rect = other.getBoundingClientRect(); return direction === 'right' ? rect.left >= edge.right - 1 : rect.right <= edge.left + 1; };
          const next = [...doc.querySelectorAll<HTMLElement>('[data-gamepad-column]')].filter(other => other !== column && visible(other) && beside(other))
            .sort((a, b) => Math.abs(a.getBoundingClientRect().left - edge.left) - Math.abs(b.getBoundingClientRect().left - edge.left))[0];
          const gap = (item: HTMLElement) => { const rect = focusBox(item).getBoundingClientRect(); return Math.abs((rect.top + rect.bottom) / 2 - middle); };
          if (next) target = candidates(next).sort((a, b) => gap(a) - gap(b))[0];
        }
        // Handheld mode's top bar holds the page tabs: down enters the page and up from its top returns to the tab.
        const handheldBar = scope === doc ? doc.querySelector<HTMLElement>('.handheld-shell .topbar') : null;
        if (!target && handheldBar && direction === 'down' && handheldBar.contains(element)) { enterPage(); return; }
        if (!target && handheldBar && direction === 'up' && element.closest('.page-scroll')) {
          const shell = element.closest('.content-shell');
          const tab = candidates(handheldBar).find(item => item.matches('.handheld-tabs .active')) ?? candidates(handheldBar)[0];
          if (shell && tab) { sidebarReturns.set(shell, element); focus(tab); return; }
        }
        if (!target && scope === doc && direction === 'left') {
          const shell = element.closest('.content-shell');
          const sidebar = doc.querySelector<HTMLElement>('.sidebar');
          if (shell && sidebar) {
            target = candidates(sidebar).find(item => item.matches('.nav-item.active'))
              ?? candidates(sidebar).find(item => item.matches('.nav-item'));
            if (target) {
              sidebarReturns.set(shell, element);
              // This is a focus handoff, not a page change. In particular,
              // leaving a game detail must not reselect/reset its Library page.
              focus(target);
              return;
            }
          }
        }
        focus(target, true);
      }
    } else if (value === 'accept') activate();
    else if (value === 'back') back();
    else if (value === 'search') search();
    else if (value === 'options') {
      const origin = detailReturn && focused()?.closest('[data-gamepad-detail]')?.getAttribute('data-gamepad-detail') === detailReturn.id ? detailReturn.origin : focused();
      const trigger = origin?.closest('.library-card-wrap')?.querySelector<HTMLElement>('[data-game-menu-trigger]');
      if (trigger && enabled(trigger)) trigger.click();
    } else if (scope instanceof HTMLElement && scope.hasAttribute('data-gamepad-gallery')) {
      // Shoulder buttons change only the active gallery, never the page behind it.
      const target = scope.querySelector<HTMLElement>(value === 'previous-page' ? '[data-gamepad-gallery-previous]' : '[data-gamepad-gallery-next]');
      if (target && enabled(target)) target.click();
    } else if (scope === doc) {
      options.page(value === 'previous-page' ? -1 : 1);
      pageFocus();
    }
  };
  const scroll = (value: number, elapsed: number) => {
    const canScroll = (element: HTMLElement) => element.scrollHeight > element.clientHeight && /auto|scroll/.test(win.getComputedStyle(element).overflowY);
    let element = focused();
    while (element && !canScroll(element)) element = element.parentElement ?? undefined;
    element ??= [...scope.querySelectorAll<HTMLElement>('pre,.page-scroll,.game-dialog')].find(canScroll);
    if (element) element.scrollTop += value * elapsed * 0.75;
  };
  const tick = (now: number) => {
    if (stopped) return;
    const elapsed = Math.min(40, Math.max(0, now - previousTime)); previousTime = now;
    try {
      const streaming = doc.documentElement.dataset.remotePlay === 'captured';
      if (doc.hidden || !doc.hasFocus() || streaming) {
        if (active) blur();
        inputs.forEach(input => input.reset());
        // Remote Play's stream has the controller: View + Menu together gives it back to Nexus K.
        const chord = streaming && !doc.hidden && readPads([...win.navigator.getGamepads?.() ?? []]).some(pad => pressed(pad, 8) && pressed(pad, 9));
        if (chord && !releaseHeld) options.release?.();
        releaseHeld = chord;
      } else {
        releaseHeld = false;
        const pads = readPads([...win.navigator.getGamepads?.() ?? []]);
        const present = new Set<string>();
        let handled = false;
        for (const pad of pads) {
          const key = `${pad.index}:${pad.id}`; present.add(key);
          if (!inputs.has(key)) inputs.set(key, new PadInput());
          const next = inputs.get(key)!.poll(pad, now);
          if (!handled && (next.action || next.scroll)) {
            handled = true; keyboardDriven = false; setMode(true); usedPad(pad);
            // The debug code listens for the directions.
            if (next.action && directions.includes(next.action as Direction)) win.dispatchEvent(new CustomEvent('xodus-pad-direction', { detail: next.action }));
            if (next.action) action(next.action);
            if (next.scroll) scroll(next.scroll, elapsed);
          }
        }
        for (const key of inputs.keys()) if (!present.has(key)) inputs.delete(key);
        if (!pads.length && !keyboardDriven) { setMode(false); closePicker(false); }
        if (active) ensureFocus();
      }
    } catch { blur(); inputs.clear(); } // Unsupported browser/device must not break mouse UI.
    frame = win.requestAnimationFrame(tick);
  };
  win.addEventListener('pointerdown', pointer, true);
  win.addEventListener('pointermove', pointerMove, true);
  win.addEventListener('keydown', keyboard, true);
  win.addEventListener('keydown', escapeBack);
  win.addEventListener('blur', blur);
  win.addEventListener('xodus-pad-command', command);
  doc.addEventListener('visibilitychange', blur);
  frame = win.requestAnimationFrame(tick);
  return () => {
    stopped = true; win.cancelAnimationFrame(frame); closePicker(false); setMode(false); inputs.clear();
    win.removeEventListener('pointerdown', pointer, true);
    win.removeEventListener('pointermove', pointerMove, true);
    win.removeEventListener('keydown', keyboard, true);
    win.removeEventListener('keydown', escapeBack);
    win.removeEventListener('blur', blur); win.removeEventListener('xodus-pad-command', command); doc.removeEventListener('visibilitychange', blur);
  };
}
