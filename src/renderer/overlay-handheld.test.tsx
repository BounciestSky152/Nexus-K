import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NexusOverlayView, overlayTabs, stepTab } from './Overlay';
import { AddFriendPicker, OverlaySocial } from './OverlaySocial';

const storage = (layout: string) => ({ getItem: (key: string) => key === 'xodus-nexus.layout' ? layout : null, setItem: () => {}, removeItem: () => {} });
function render(layout: 'handheld' | 'desktop') {
  vi.stubGlobal('window', { launcher: {}, localStorage: storage(layout), addEventListener: () => {}, removeEventListener: () => {} });
  return renderToStaticMarkup(<NexusOverlayView />);
}
afterEach(() => vi.unstubAllGlobals());

describe('Kilohertz tabs for LB and RB', () => {
  it('runs through the game tabs, then friends, messages and party', () => {
    expect(overlayTabs(true, true, false)).toEqual(['game', 'achievements', 'invites', 'friends', 'messages', 'party']);
    expect(overlayTabs(true, false, true)).toEqual(['game', 'achievements', 'friends', 'messages', 'party']);
    // With no game, the desktop overlay's left column says so; Handheld mode keeps a Game tab for it.
    expect(overlayTabs(false, false, false)).toEqual(['friends', 'messages', 'party']);
    expect(overlayTabs(false, false, true)).toEqual(['game', 'friends', 'messages', 'party']);
  });

  it('wraps around at either end', () => {
    const tabs = overlayTabs(true, true, true);
    expect(stepTab(tabs, 'game', 1)).toBe('achievements');
    expect(stepTab(tabs, 'invites', 1)).toBe('friends');
    expect(stepTab(tabs, 'party', 1)).toBe('game');
    expect(stepTab(tabs, 'game', -1)).toBe('party');
    // A tab that has gone, such as Game invites after the game closed, steps from the first.
    expect(stepTab(overlayTabs(false, false, false), 'invites', 1)).toBe('messages');
  });
});

describe('Kilohertz in Handheld mode', () => {
  it('draws one panel with the tabs along the top and the button guide along the bottom', () => {
    const html = render('handheld');
    expect(html).toContain('nexus-overlay handheld');
    expect(html).toContain('overlay-hh-tabs');
    expect(html).toContain('Kilohertz');
    expect(html).toContain('aria-label="Controller buttons"');
    expect(html).toMatch(/Select.*Back.*Switch tabs/);
    expect(html).not.toContain('nexus-overlay-body');
    // The friends panel stays loaded behind the game tabs, and a controller starts on Close when no game runs.
    expect(html).toMatch(/class="overlay-hh-social" hidden=""/);
    expect(html).toMatch(/<button class="primary" data-gamepad-initial=""[^>]*>Close<\/button>/);
  });

  it('keeps the desktop overlay as it was, with columns a controller can cross', () => {
    const html = render('desktop');
    expect(html).toContain('nexus-overlay-body');
    expect(html).toContain('class="overlay-column" data-gamepad-column');
    expect(html).toContain('class="overlay-card overlay-social" data-gamepad-column');
    expect(html).not.toContain('overlay-hh-tabs');
    expect(html).toContain('Back on controller');
  });
});

describe('friends panel driven by the overlay', () => {
  it('leaves its tabs to Handheld mode and keeps Refresh beside the search', () => {
    vi.stubGlobal('window', { launcher: {} });
    const bare = renderToStaticMarkup(<OverlaySocial visibleKey={0} bare />);
    expect(bare).not.toContain('role="tablist"');
    expect(bare).toMatch(/Add friend<\/button><button class="social-refresh"[^>]*aria-label="Refresh"/);
    const tabs = renderToStaticMarkup(<OverlaySocial visibleKey={0} tab="messages" initialTab />);
    expect(tabs).toContain('role="tablist"');
    expect(tabs).toMatch(/<button role="tab" aria-selected="true" class="active" data-gamepad-initial="">[^]*?Messages/);
    expect(tabs.match(/data-gamepad-initial/g)).toHaveLength(1);
  });

  it('lets B close a picker through its back button', () => {
    vi.stubGlobal('window', { launcher: {} });
    expect(renderToStaticMarkup(<AddFriendPicker account="me" friends={[]} back={() => {}} />)).toContain('data-gamepad-detail-back');
  });
});
