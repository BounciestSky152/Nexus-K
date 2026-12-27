import { describe, expect, it } from 'vitest';
import { handheldZoom, layouts, readLayout, readLayoutPreference, typeInto } from './handheld';

class FakeField {
  private current = ''; events: string[] = []; selectionStart: number | null = null; selectionEnd: number | null = null;
  get value() { return this.current; }
  set value(next: string) { this.current = next; }
  setSelectionRange(start: number, end: number) { this.selectionStart = start; this.selectionEnd = end; }
  dispatchEvent(event: Event) { this.events.push(event.type); return true; }
}
const field = (value: string, start = value.length, end = start) => { const f = new FakeField(); f.value = value; f.selectionStart = start; f.selectionEnd = end; return f; };
const storage = (value: string | null) => ({ getItem: () => value }) as unknown as Storage;

describe('handheld mode', () => {
  it('types at the caret and replaces a selection, sending an input event', () => {
    const f = field('hlo', 1); typeInto(f, 'e'); expect(f.value).toBe('helo'); expect(f.selectionStart).toBe(2); expect(f.events).toEqual(['input']);
    const g = field('hello', 1, 4); typeInto(g, 'a'); expect(g.value).toBe('hao');
  });
  it('erases the character before the caret, or the selection', () => {
    const f = field('hello', 5); typeInto(f, 'Backspace'); expect(f.value).toBe('hell'); expect(f.selectionStart).toBe(4);
    const g = field('hello', 1, 4); typeInto(g, 'Backspace'); expect(g.value).toBe('ho');
    const h = field('', 0); typeInto(h, 'Backspace'); expect(h.value).toBe('');
  });
  it('types at the end of fields without a caret, like number fields', () => {
    const f = field('12'); f.selectionStart = null; f.selectionEnd = null; typeInto(f, '3'); expect(f.value).toBe('123');
  });
  it('resolves Auto, the default, to Handheld only on a handheld or in Gaming Mode', () => {
    expect(layouts.map(([value]) => value)).toEqual(['auto', 'handheld', 'desktop']);
    expect(readLayoutPreference(storage(null))).toBe('auto'); expect(readLayoutPreference(storage('weird'))).toBe('auto');
    expect(readLayout(storage(null), false)).toBe('desktop'); expect(readLayout(storage('auto'), true)).toBe('handheld');
    expect(readLayout(storage('weird'), true)).toBe('handheld');
    // A saved choice wins either way.
    expect(readLayout(storage('handheld'), false)).toBe('handheld'); expect(readLayout(storage('desktop'), true)).toBe('desktop');
    // Without the launcher bridge (as in this test) the device counts as a desktop.
    expect(readLayout(storage(null))).toBe('desktop');
  });
  it('scales the launcher to about a 940 by 600 window, never below its own size', () => {
    expect(handheldZoom(1280, 800)).toBe(1.33); // Steam Deck
    expect(handheldZoom(1920, 1080)).toBe(1.8); // ROG Ally
    expect(handheldZoom(2560, 1600)).toBe(2.67); // Legion Go
    expect(handheldZoom(1100, 1400)).toBe(1.17); // Narrow windows scale by width.
    expect(handheldZoom(800, 600)).toBe(1); expect(handheldZoom(0, 0)).toBe(1); expect(handheldZoom(9000, 9000)).toBe(3);
  });
});
