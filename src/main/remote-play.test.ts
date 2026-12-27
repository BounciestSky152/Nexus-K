import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ WebContentsView: class {}, session: {}, shell: {} }));
const { microsoftPage, remotePlayPermission, remotePlayUserAgent, stageBounds, xboxPage, REMOTE_PLAY_URL } = await import('./remote-play.js');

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
  it('keeps the stream inside the window, and ignores anything that is not a rectangle', () => {
    const window = { width: 1280, height: 800 };
    expect(stageBounds({ x: 20.4, y: 120, width: 1240, height: 600.6 }, window)).toEqual({ x: 20, y: 120, width: 1240, height: 601 });
    expect(stageBounds({ x: -40, y: 700, width: 400, height: 300 }, window)).toEqual({ x: 0, y: 700, width: 360, height: 100 });
    expect(stageBounds({ x: 1200, y: 10, width: 400, height: 50 }, window)).toEqual({ x: 1200, y: 10, width: 80, height: 50 });
    for (const bad of [undefined, null, 'x', { x: 1, y: 2, width: 'wide', height: 3 }, { x: 0, y: 0, width: 0, height: 10 }, { x: 1280, y: 0, width: 10, height: 10 }, { x: Number.NaN, y: 0, width: 5, height: 5 }]) expect(stageBounds(bad, window)).toBeUndefined();
  });
});
