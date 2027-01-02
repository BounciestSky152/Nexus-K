// The Handheld mode tour: a new install's first look at Handheld mode. One part of the screen at a time is lit
// while the rest dims, with a card that explains it. It works with a controller, the touch screen, or a
// keyboard and mouse, and its button marks follow whichever was used last.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Page } from '../shared/types';
import { PadGlyph } from './PadGlyph';
import { usePadFamily } from './gamepads';
import { viewportZoom } from './handheld';

const tourEvent = 'xodus-tour';
/** Starts the tour from the beginning (Settings' debug menu). */
export function startTour(): void { window.dispatchEvent(new Event(tourEvent)); }
/** Calls `onStart` when something asks for the tour. */
export function useTourRequests(onStart: () => void): void {
  const callback = useRef(onStart);
  callback.current = onStart;
  useEffect(() => { const start = () => callback.current(); window.addEventListener(tourEvent, start); return () => window.removeEventListener(tourEvent, start); }, []);
}

type Step = { target?: string; title: string; body: ReactNode };
type Box = { left: number; top: number; width: number; height: number };
const PAD = 8, GAP = 16, EDGE = 16, CARD = 440;

/** Where a step's target is, in page lengths (Handheld mode scales the page), with a little room around it. */
function measure(selector: string | undefined): Box | undefined {
  if (!selector) return;
  const element = [...document.querySelectorAll<HTMLElement>(selector)].find(item => item.getClientRects().length > 0);
  if (!element) return;
  const rect = element.getBoundingClientRect(), zoom = viewportZoom();
  return { left: rect.left / zoom - PAD, top: rect.top / zoom - PAD, width: rect.width / zoom + PAD * 2, height: rect.height / zoom + PAD * 2 };
}
const same = (a: Box | undefined, b: Box | undefined) => a === b || Boolean(a && b && Math.abs(a.left - b.left) < .5 && Math.abs(a.top - b.top) < .5
  && Math.abs(a.width - b.width) < .5 && Math.abs(a.height - b.height) < .5);

/** The card goes on whichever side of the lit area has more room, lined up with it; centred when nothing is lit. */
export function cardPlacement(box: Box | undefined, width: number, height: number): CSSProperties | undefined {
  if (!box) return;
  const card = Math.min(CARD, width - EDGE * 2);
  const left = Math.max(EDGE, Math.min(width - EDGE - card, box.left + box.width / 2 - card / 2));
  const below = height - (box.top + box.height), above = box.top;
  return below >= above ? { left, top: Math.min(height - EDGE, box.top + box.height + GAP) } : { left, bottom: Math.max(EDGE, height - box.top + GAP) };
}

export function HandheldTour({ go, onDone }: { go: (page: Page) => void; onDone: () => void }) {
  const keys = usePadFamily() === 'keyboard';
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box>();
  const [view, setView] = useState({ width: 0, height: 0 });
  const next = useRef<HTMLButtonElement>(null);
  const hasGames = typeof document !== 'undefined' && Boolean(document.querySelector('.hm-rail'));
  const steps: Step[] = [
    { title: 'Welcome to Nexus K', body: <>Nexus K is set up for your handheld. Use its controls, the touch screen, or a keyboard and mouse: they all work everywhere.</> },
    { target: '.handheld-tabs', title: 'Pages', body: <>Home, Library, Store and Remote Play live up here. Press <PadGlyph button="lb" /> and <PadGlyph button="rb" /> to move between them, or select one.</> },
    hasGames
      ? { target: '.hm-rail', title: 'Your games', body: <>Your recent games line up here. Select one to bring up its art, then select it again to play. All games opens your whole library.</> }
      : { target: '.hm-welcome', title: 'Your games', body: <>Your games will line up here. Start by installing one from the Store, or import one you already have.</> },
    { target: '.handheld-downloads', title: 'Downloads', body: <>Installs and updates show their progress here. Select it to see the whole queue.</> },
    { target: '.handheld-guide', title: 'Button guide', body: <>This bar shows what the {keys ? 'keys do' : 'buttons do'} on every screen. <PadGlyph button="a" /> selects and <PadGlyph button="b" /> goes back{keys ? '; the arrow keys move around' : ''}.</> },
    { target: '.handheld-account', title: 'Your profile', body: <>Select your picture to see your Xbox profile. To switch accounts, {keys ? 'right-click it or press the menu key on it' : <>press <PadGlyph button="view" /> on it, or hold it</>}. Settings is at the top right.</> },
    { title: "You're all set", body: <>Enjoy your games. The button guide at the bottom is there whenever you need a reminder.</> },
  ];
  const step = steps[index], last = index === steps.length - 1;

  // The tour is about Home's screen.
  useEffect(() => { go('home'); }, [go]);
  // Keep the light on its target while the page settles, scrolls or resizes.
  useLayoutEffect(() => {
    let frame = 0;
    const track = () => {
      const zoom = viewportZoom();
      setView(current => current.width === window.innerWidth / zoom && current.height === window.innerHeight / zoom ? current : { width: window.innerWidth / zoom, height: window.innerHeight / zoom });
      const measured = measure(step.target);
      setBox(current => same(current, measured) ? current : measured);
      frame = window.requestAnimationFrame(track);
    };
    track();
    return () => window.cancelAnimationFrame(frame);
  }, [step.target]);
  useEffect(() => { next.current?.focus(); }, [index]);

  const finish = () => onDone();
  const placement = cardPlacement(box, view.width, view.height);
  return <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body"
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(); } }}>
    <div className={box ? 'tour-spot' : 'tour-spot none'} style={box} aria-hidden="true" />
    <section key={index} className={placement ? 'tour-card' : 'tour-card center'} style={placement}>
      <span className="tour-step">{index + 1} of {steps.length}</span>
      <h2 id="tour-title">{step.title}</h2>
      <p id="tour-body">{step.body}</p>
      <div className="tour-actions">
        <button type="button" className="tour-skip" onClick={finish}>{last ? 'Close' : 'Skip tour'}</button>
        <span className="tour-dots" aria-hidden="true">{steps.map((_, dot) => <i key={dot} className={dot === index ? 'on' : undefined} />)}</span>
        <button type="button" className="secondary" data-gamepad-cancel disabled={index === 0} onClick={() => setIndex(index - 1)}>Back</button>
        <button type="button" className="primary" ref={next} onClick={() => last ? finish() : setIndex(index + 1)}>{last ? 'Done' : 'Next'}</button>
      </div>
    </section>
  </div>;
}
