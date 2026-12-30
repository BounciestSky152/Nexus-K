import { useLayoutEffect, useState, type RefObject } from 'react';

/** How many columns at least `min` px wide fit an element's width, so a shelf is always exactly one full row. */
export function useFitColumns(ref: RefObject<HTMLElement | null>, min: number, deps: unknown[] = []): number {
  const [fit, setFit] = useState(6);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => { const width = element.clientWidth, gap = parseFloat(getComputedStyle(element).columnGap) || 15; if (width > 0) setFit(Math.max(1, Math.floor((width + gap) / (min + gap)))); };
    measure();
    const observer = new ResizeObserver(measure); observer.observe(element);
    return () => observer.disconnect();
  }, deps);
  return fit;
}
