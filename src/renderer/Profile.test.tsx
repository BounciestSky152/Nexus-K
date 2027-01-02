import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { demoSnapshot } from '../shared/demo-data';
import { AccountSwitcher, playedLabel, ProfilePage, tenureLabel } from './Profile';

describe('Xbox profile', () => {
  it('words tenure and when a game was last played', () => {
    expect([tenureLabel('1'), tenureLabel('9'), tenureLabel('Founder')]).toEqual(['1 year on Xbox', '9 years on Xbox', 'Founder']);
    const now = new Date(2027, 0, 10, 15);
    expect(playedLabel(new Date(2027, 0, 10, 1).toISOString(), now)).toBe('Played today');
    expect(playedLabel(new Date(2027, 0, 9, 23).toISOString(), now)).toBe('Played yesterday');
    expect(playedLabel(new Date(2027, 0, 5, 12).toISOString(), now)).toBe('Played 5 days ago');
    expect(playedLabel(new Date(2027, 0, 1, 12).toISOString(), now)).toMatch(/^Played Jan 1$/);
    expect(playedLabel(new Date(2025, 5, 3, 12).toISOString(), now)).toMatch(/2025/);
    expect(playedLabel('not a date', now)).toBeUndefined();
  });
  it('shows the signed-in player straight away while the full profile loads', () => {
    const html = renderToStaticMarkup(<ProfilePage data={demoSnapshot()} avatar={<span />} membership="Game Pass Ultimate" openSettings={() => {}} openGame={() => {}} />);
    expect(html).toContain('<h1>NexusPlayer</h1>');
    expect(html).toContain('Game Pass Ultimate');
    expect(html).toContain('Switch profile');
    expect(html).toContain('Recently played');
    expect(html).toContain('pf-game placeholder');
  });
  it('asks a signed-out player to sign in', () => {
    const data = demoSnapshot();
    const html = renderToStaticMarkup(<ProfilePage data={{ ...data, auth: { ...data.auth, stored: false, gamertag: undefined } }} avatar={<span />} openSettings={() => {}} openGame={() => {}} />);
    expect(html).toContain('Not signed in');
    expect(html).toContain('Sign in');
    expect(html).not.toContain('Recently played');
  });
  it('opens the account switcher as a dialog a controller can close', () => {
    const html = renderToStaticMarkup(<AccountSwitcher data={demoSnapshot()} onClose={() => {}} toast={() => {}} />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('Switch profile');
    expect(html).toContain('data-gamepad-cancel');
    expect(html).toContain('Loading your accounts');
  });
});
