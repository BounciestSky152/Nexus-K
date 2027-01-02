import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { cardPlacement, HandheldTour } from './HandheldTour';

describe('Handheld mode tour', () => {
  it('starts with a welcome card the controller, keyboard and touch can all work', () => {
    const html = renderToStaticMarkup(<HandheldTour go={() => {}} onDone={() => {}} />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('Welcome to Nexus K');
    expect(html).toContain('1 of 7');
    expect(html).toContain('data-gamepad-cancel');
    expect(html).toContain('Skip tour');
  });
  it('puts the card on the roomier side of what is lit, inside the screen', () => {
    expect(cardPlacement(undefined, 1280, 800)).toBeUndefined();
    // The tabs along the top: the card goes below them.
    expect(cardPlacement({ left: 300, top: 8, width: 500, height: 56 }, 1280, 800)).toEqual({ left: 330, top: 80 });
    // The button guide along the bottom: above it, kept off the screen's edge.
    expect(cardPlacement({ left: -8, top: 740, width: 1296, height: 68 }, 1280, 800)).toEqual({ left: 420, bottom: 76 });
    expect(cardPlacement({ left: 1180, top: 8, width: 90, height: 50 }, 1280, 800)).toEqual({ left: 824, top: 74 });
  });
});
