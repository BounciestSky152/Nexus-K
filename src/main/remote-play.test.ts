import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ BrowserWindow: class {}, session: {}, shell: {} }));
const { microsoftPage, remotePlayPermission, remotePlayUserAgent, xboxPage, REMOTE_PLAY_URL } = await import('./remote-play.js');

describe('Remote Play window rules', () => {
  it('stays on the Xbox player and Microsoft sign-in pages', () => {
    expect(microsoftPage(REMOTE_PLAY_URL)).toBe(true);
    for (const url of ['https://www.xbox.com/en-US/play/consoles/launch/F4001ABCDEF', 'https://login.live.com/oauth20_authorize.srf?x=1',
      'https://login.microsoftonline.com/consumers/', 'https://account.microsoft.com/', 'https://sisu.xboxlive.com/connect', 'https://xbox.com/'])
      expect(microsoftPage(url), url).toBe(true);
    for (const url of ['http://www.xbox.com/play', 'https://www.xbox.com.evil.example/', 'https://evilxbox.com/', 'https://example.com/?next=https://www.xbox.com',
      'javascript:alert(1)', 'file:///etc/passwd', 'not a url', 'https://github.com/'])
      expect(microsoftPage(url), url).toBe(false);
  });

  it('gives permissions only to xbox.com, and the microphone but never the camera', () => {
    expect(xboxPage('https://www.xbox.com/en-US/play/consoles')).toBe(true);
    // xbox.com redirects browsers here.
    expect(xboxPage('https://play.xbox.com/en-US/play/consoles')).toBe(true);
    expect(remotePlayPermission('pointerLock', 'https://play.xbox.com')).toBe(true);
    expect(xboxPage('https://dev.play.xbox.com/')).toBe(false);
    expect(xboxPage('https://login.live.com/')).toBe(false);
    for (const permission of ['fullscreen', 'pointerLock', 'keyboardLock', 'clipboard-sanitized-write'])
      expect(remotePlayPermission(permission, 'https://www.xbox.com'), permission).toBe(true);
    expect(remotePlayPermission('media', 'https://www.xbox.com', ['audio'])).toBe(true);
    expect(remotePlayPermission('media', 'https://www.xbox.com', ['audio', 'video'])).toBe(false);
    expect(remotePlayPermission('media', 'https://www.xbox.com', ['video'])).toBe(false);
    expect(remotePlayPermission('media', 'https://www.xbox.com')).toBe(false);
    for (const permission of ['notifications', 'geolocation', 'display-capture', 'openExternal', 'clipboard-read'])
      expect(remotePlayPermission(permission, 'https://www.xbox.com'), permission).toBe(false);
    expect(remotePlayPermission('fullscreen', 'https://login.live.com')).toBe(false);
    expect(remotePlayPermission('media', 'https://example.com', ['audio'])).toBe(false);
  });

  it('presents Microsoft Edge on Windows at the Chromium version Electron runs', () => {
    const agent = remotePlayUserAgent('142.0.7444.59');
    expect(agent).toBe('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0');
    expect(agent).not.toMatch(/Electron|Linux/);
  });
});
