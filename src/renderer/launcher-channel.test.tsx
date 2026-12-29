import { describe, expect, it } from 'vitest';
import { launcherNote } from './App';

describe('launcher update channel note', () => {
  it('says when Stable offers a release it is holding back', () => {
    const base = { currentVersion: '0.0.49.78', checking: false };
    const held = { heldVersion: '0.0.49.80', heldUntil: '2026-12-29T15:00:00Z' };
    expect(launcherNote(base)).toBe('Check GitHub for launcher updates.');
    expect(launcherNote({ ...base, latestVersion: '0.0.49.79' })).toBe('Version 0.0.49.79 is available.');
    expect(launcherNote({ ...base, ...held })).toMatch(/^Version 0\.0\.49\.80 comes to Stable on \S+ at \d/);
    expect(launcherNote({ ...base, latestVersion: '0.0.49.79', ...held })).toMatch(/^Version 0\.0\.49\.79 is available\. Version 0\.0\.49\.80 comes to Stable on /);
  });
});
