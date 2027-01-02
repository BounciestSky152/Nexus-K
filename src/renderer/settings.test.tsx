import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { demoSnapshot } from '../shared/demo-data';
import { backgroundSound, SettingsPage } from './App';

describe('Settings diagnostics', () => {
  it('does not call an unpublished development build the latest published release', () => {
    const html = renderToStaticMarkup(<SettingsPage data={demoSnapshot()} toast={() => {}} />);
    expect(html).toContain(`<h2>${demoSnapshot().launcherUpdate?.currentVersion}</h2>`);
    expect(html).not.toContain('latest published release');
    expect(html).toContain('Check GitHub for launcher updates.');
  });
  it('keeps technical details in the Advanced section, without a CLI command list', () => {
    const html = renderToStaticMarkup(<SettingsPage data={demoSnapshot()} toast={() => {}} />);
    // Advanced is the last section, shown only once it is picked.
    const details = html.slice(html.indexOf('<div class="settings-pane" id="settings-pane-advanced"'));
    expect(details.split('>')[0]).toContain('hidden');
    expect(html).toMatch(/<div class="settings-pane" id="settings-pane-general" aria-label="General">/);
    expect(details).toContain('Build dependencies');
    expect(details).toContain('COMMIT');
    expect(details).toContain('Verbose game logs');
    // Verbose logs is a switch saved with the other typed-in settings from the bar at the bottom.
    expect(details).toContain('role="switch" aria-label="Verbose game logs"');
    expect(details).not.toContain('Save diagnostics');
    expect(details).toContain('Build backend from source');
    expect(details).not.toContain('Install upstream snapshot');
    expect(details).not.toContain('Check upstream snapshot');
    const main = html.replace(details!, '');
    expect(main).not.toContain('Build dependencies');
    expect(main).not.toContain('Verbose game logs');
    expect(main).not.toContain('PROTON HEAD');
    expect(main).not.toContain('Install upstream snapshot');
    expect(main).not.toContain('Official GitHub Actions snapshot');
    expect(main).not.toContain('Build backend from source');
    expect(main).not.toContain('Rebuild backend');
    expect(main).not.toContain('Install / update backend');
    expect(main).toContain('Nexus runtime');
    expect(main).toContain('Open backend diagnostic log');
    expect(main).toContain('No passwords, tokens or account contents');
    expect(main).not.toContain('Install Nexus runtime');
    expect(html).not.toContain('Advertised commands');
  });
  it('shows an installed upstream runtime separately from an unpublished Nexus release', () => {
    const data = demoSnapshot();
    data.runtime.name = 'xodus-proton-7c0b4354';
    data.runtime.nexusAvailable = false;
    data.runtime.nexusError = 'No Nexus runtime release has been published yet.';
    data.backend.releaseAvailable = false;
    data.backend.blockReason = 'No compatible Nexus backend release has been published yet.';
    const html = renderToStaticMarkup(<SettingsPage data={data} toast={() => {}} />);
    expect(html).toContain('Active: Xodus Proton runtime');
    expect(html).toContain('OTHER RUNTIME');
    expect(html).toContain(data.runtime.nexusError);
    expect(html).toContain(data.backend.blockReason);
    expect(html).not.toContain('Install / update backend');
    expect(html).not.toContain('Install upstream snapshot');
  });
  it('keeps actionable errors visible and unsupported sign-in disabled', () => {
    const data = demoSnapshot();
    data.backend.capabilities.login = false;
    data.backend.blockReason = 'Cargo is missing. Install it before building.';
    data.runtime.error = 'SHA-512 verification failed.';
    const html = renderToStaticMarkup(<SettingsPage data={data} toast={() => {}} />);
    const main = html.replace(/<details\b[^>]*>[\s\S]*?<\/details>/, '');
    expect(main).toContain(data.backend.blockReason);
    expect(main).toContain(data.runtime.error);
    expect(main).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Sign in again<\/button>/);
  });
});

it('plays a video background sound only when it is on and nothing should silence it', () => {
  const video = { kind: 'video' as const, video: 'nexus-media://background/video-a.mp4', dim: 55, motion: true, panels: 80, desktop: false, audio: true, volume: 60 };
  expect(backgroundSound(video, false, false)).toBe(true);
  expect(backgroundSound({ ...video, audio: false }, false, false)).toBe(false);
  expect(backgroundSound(video, true, false)).toBe(false);
  expect(backgroundSound(video, false, true)).toBe(false);
  expect(backgroundSound({ ...video, motion: false }, false, false)).toBe(false);
  expect(backgroundSound({ ...video, volume: 0 }, false, false)).toBe(false);
  expect(backgroundSound({ ...video, kind: 'aurora' }, false, false)).toBe(false);
});

it('lists the Settings sections, shows one at a time and marks the ones that need attention', () => {
  const data = demoSnapshot();
  const html = renderToStaticMarkup(<SettingsPage data={{ ...data, backend: { ...data.backend, available: false } }} toast={() => {}} />);
  for (const label of ['General', 'Account', 'Appearance', 'Kilohertz overlay', 'Downloads &amp; storage', 'Runtime', 'Backend', 'Advanced']) expect(html).toContain(`<span>${label}</span>`);
  expect(html).toMatch(/<button aria-current="page" aria-controls="settings-pane-general">/);
  expect(html.match(/class="settings-pane"[^>]*hidden/g)).toHaveLength(7);
  expect(html).toContain('aria-label="Backend not installed"');
});

it('groups every section into titled cards of rows and saves typed-in settings from one bar', () => {
  const data = demoSnapshot();
  const html = renderToStaticMarkup(<SettingsPage data={data} toast={() => {}} />);
  // Each section leads with its status card, then groups of rows.
  for (const title of ['Updates', 'Steam', 'Downloads', 'Storage', 'Launch paths', 'Channel', 'Diagnostics', 'Game logging', 'Look', 'Shortcut', 'Pop-ups'])
    expect(html).toContain(`<h3 class="set-group-title">${title}</h3>`);
  expect(html.match(/class="set-hero/g)?.length).toBeGreaterThanOrEqual(5);
  // No Save buttons scattered through the sections, and no bar until something changes.
  expect(html).not.toContain('Save download limit');
  expect(html).not.toContain('set-savebar');
  expect(html).toContain('aria-label="Download speed limit in MiB/s"');
  expect(html).toContain('aria-label="Browse for default game location"');
});
