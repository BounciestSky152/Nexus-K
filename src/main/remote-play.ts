import { BrowserWindow, session, shell, type Session } from 'electron';

/** Microsoft's own Xbox Remote Play player. xbox.com picks the language and region. */
export const REMOTE_PLAY_URL = 'https://www.xbox.com/play/consoles';
/** Remote Play keeps its own Microsoft sign-in, apart from Nexus K's Xbox account. */
export const REMOTE_PLAY_PARTITION = 'persist:xbox-remote-play';

/** The player and Microsoft's sign-in pages. Every other link opens in the system browser. */
const MICROSOFT_DOMAINS = ['xbox.com', 'live.com', 'microsoft.com', 'microsoftonline.com', 'xboxlive.com'];
/** Full screen, mouse and keyboard capture for games, and the microphone for chat. */
const PERMISSIONS = new Set(['fullscreen', 'pointerLock', 'keyboardLock', 'clipboard-sanitized-write', 'media']);

function https(url: string): URL | undefined {
  try { const parsed = new URL(url); return parsed.protocol === 'https:' ? parsed : undefined; } catch { return undefined; }
}

export function microsoftPage(url: string): boolean {
  const hostname = https(url)?.hostname;
  return Boolean(hostname && MICROSOFT_DOMAINS.some(domain => hostname === domain || hostname.endsWith(`.${domain}`)));
}

/** Only the player gets permissions, not the sign-in pages. xbox.com sends browsers on to play.xbox.com. */
export function xboxPage(url: string): boolean {
  const hostname = https(url)?.hostname;
  return hostname === 'play.xbox.com' || hostname === 'www.xbox.com' || hostname === 'xbox.com';
}

export function remotePlayPermission(permission: string, url: string, mediaTypes?: readonly string[]): boolean {
  if (!xboxPage(url) || !PERMISSIONS.has(permission)) return false;
  return permission !== 'media' || Boolean(mediaTypes?.length && mediaTypes.every(type => type === 'audio'));
}

/**
 * Microsoft streams 1080p only to Windows browsers and reads the browser from its user agent, so the
 * player sees Microsoft Edge on Windows, at the Chromium version Electron really runs.
 */
export function remotePlayUserAgent(chrome: string): string {
  const major = /^\d+/.exec(chrome)?.[0] ?? '140';
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36 Edg/${major}.0.0.0`;
}

/** Xbox Remote Play in its own window: Microsoft's player streams the console, with no access to Nexus K. */
export class RemotePlay {
  private window?: BrowserWindow;
  private configured?: Session;

  constructor(private readonly options: { icon: string; fullscreen: () => boolean }) {}

  open(): void {
    const current = this.window;
    if (current && !current.isDestroyed()) {
      if (current.isMinimized()) current.restore();
      current.show(); current.focus();
      return;
    }
    const window = new BrowserWindow({
      title: 'Remote Play · Xodus Nexus K', width: 1280, height: 800, minWidth: 640, minHeight: 400,
      backgroundColor: '#080a0c', icon: this.options.icon, autoHideMenuBar: true, fullscreen: this.options.fullscreen(),
      webPreferences: { session: this.session(), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, spellcheck: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    this.window = window;
    this.guard(window.webContents);
    window.on('page-title-updated', event => event.preventDefault());
    window.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'F11') { event.preventDefault(); window.setFullScreen(!window.isFullScreen()); }
    });
    window.on('closed', () => { if (this.window === window) this.window = undefined; });
    void window.loadURL(REMOTE_PLAY_URL).catch(() => undefined);
  }

  /** Forgets the Microsoft sign-in Remote Play keeps, and closes its window. */
  async signOut(): Promise<void> {
    const current = this.window;
    this.window = undefined;
    if (current && !current.isDestroyed()) current.destroy();
    const remote = this.session();
    await remote.clearStorageData();
    await remote.clearCache();
  }

  private session(): Session {
    if (this.configured) return this.configured;
    const remote = session.fromPartition(REMOTE_PLAY_PARTITION);
    remote.setUserAgent(remotePlayUserAgent(process.versions.chrome));
    remote.setPermissionRequestHandler((_contents, permission, callback, details) =>
      callback(remotePlayPermission(permission, details.requestingUrl, 'mediaTypes' in details ? details.mediaTypes : undefined)));
    remote.setPermissionCheckHandler((_contents, permission, origin, details) =>
      remotePlayPermission(permission, origin, details.mediaType ? [details.mediaType] : undefined));
    this.configured = remote;
    return remote;
  }

  /** Keeps the window, and any sign-in pop-up, on Microsoft's pages. */
  private guard(contents: Electron.WebContents): void {
    const outside = (url: string) => { if (/^https?:\/\//i.test(url)) void shell.openExternal(url).catch(() => undefined); };
    const stay = (event: Electron.Event, url: string) => { if (!microsoftPage(url)) { event.preventDefault(); outside(url); } };
    contents.on('will-navigate', stay);
    contents.on('will-redirect', stay);
    contents.setWindowOpenHandler(({ url }) => {
      if (!microsoftPage(url)) { outside(url); return { action: 'deny' }; }
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, backgroundColor: '#080a0c', icon: this.options.icon,
        webPreferences: { session: this.session(), contextIsolation: true, nodeIntegration: false, sandbox: true } } };
    });
    contents.on('did-create-window', child => this.guard(child.webContents));
  }
}
