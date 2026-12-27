import { session, shell, WebContentsView, type BrowserWindow, type Rectangle, type Session } from 'electron';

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

/** The Remote Play page's stage, in window pixels, kept inside the window's content area. */
export function stageBounds(bounds: unknown, content: { width: number; height: number }): Rectangle | undefined {
  if (!bounds || typeof bounds !== 'object') return undefined;
  const value = bounds as Record<string, unknown>;
  const [x, y, width, height] = ['x', 'y', 'width', 'height'].map(key => Math.round(Number(value[key])));
  if (![x, y, width, height].every(Number.isFinite)) return undefined;
  const left = Math.max(0, Math.min(content.width, x)), top = Math.max(0, Math.min(content.height, y));
  const rect = { x: left, y: top, width: Math.min(content.width - left, width - (left - x)), height: Math.min(content.height - top, height - (top - y)) };
  return rect.width > 0 && rect.height > 0 ? rect : undefined;
}

/**
 * Xbox Remote Play inside the launcher window: Microsoft's player streams the console in a view over
 * the Remote Play page, with its own saved sign-in and no access to Nexus K. It keeps streaming while
 * another page is open, and F11 or the player's own full screen button lets it cover the whole window.
 */
export class RemotePlay {
  private view?: WebContentsView;
  private host?: BrowserWindow;
  private stage?: Rectangle;
  private visible = false;
  private immersive = false;
  private htmlFullscreen = false;
  private hostWasFullScreen = false;
  private touch = false;
  private configured?: Session;
  private readonly relayout = () => this.layout();
  private readonly hostNavigated = (event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
    // The launcher page reloading forgets the stage; the stream waits, hidden, until the page shows it again.
    if (event.isMainFrame && !event.isSameDocument) this.hide();
  };

  constructor(private readonly options: { window: () => BrowserWindow | null; icon: string; preload: string; ended: () => void }) {}

  /** Starts the stream, or shows the running one, over the page's stage. `visible` is false while a Nexus K menu needs that space. */
  show(bounds: unknown, visible: boolean): void {
    const host = this.options.window();
    if (!host || host.isDestroyed()) return;
    const [width, height] = host.getContentSize();
    const stage = stageBounds(bounds, { width, height });
    if (!stage) return;
    if (!this.view || this.view.webContents.isDestroyed()) this.create(host);
    this.stage = stage;
    const appearing = visible && !this.visible;
    this.visible = visible;
    this.layout();
    if (appearing) this.focus();
  }

  /** Another page is open: the stream keeps running out of sight. */
  hide(): void {
    this.visible = false;
    if (this.immersive) this.toggleFullscreen(false);
    this.layout();
    this.release();
  }

  /** Ends the stream. */
  stop(): void {
    const view = this.view, host = this.host;
    this.view = undefined; this.visible = false; this.htmlFullscreen = false;
    if (this.immersive) { this.immersive = false; if (host && !host.isDestroyed() && !this.hostWasFullScreen) host.setFullScreen(false); }
    if (host && !host.isDestroyed()) {
      host.off('resize', this.relayout);
      host.webContents.off('did-start-navigation', this.hostNavigated);
      if (view) host.contentView.removeChildView(view);
      host.webContents.focus();
    }
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
  }

  /** The controller and keyboard go to the stream. */
  focus(): void {
    if (this.view && !this.view.webContents.isDestroyed() && (this.visible || this.immersive)) this.view.webContents.focus();
  }

  /** The controller and keyboard go back to Nexus K (View + Menu on a controller). */
  release(): void {
    const host = this.host;
    if (!this.view || this.view.webContents.isDestroyed() || !this.view.webContents.isFocused() || !host || host.isDestroyed()) return;
    if (this.immersive) this.toggleFullscreen(false);
    host.webContents.focus();
  }

  /** F11: the stream covers the whole window, full screen. */
  toggleFullscreen(on = !this.immersive): void {
    const host = this.host;
    if (!this.view || !host || host.isDestroyed() || on === this.immersive) return;
    this.immersive = on;
    if (on) { this.hostWasFullScreen = host.isFullScreen(); if (!this.hostWasFullScreen) host.setFullScreen(true); }
    else if (!this.hostWasFullScreen && host.isFullScreen()) host.setFullScreen(false);
    this.layout();
    if (on) this.focus();
  }

  /** Nexus K's on-screen touch controller, which the player sees as a standard gamepad. */
  setTouch(on: boolean): void {
    this.touch = on;
    this.applyPage();
    if (on) this.focus();
  }

  /** Forgets the Microsoft sign-in Remote Play keeps, and ends the stream. */
  async signOut(): Promise<void> {
    this.stop();
    const remote = this.session();
    await remote.clearStorageData();
    await remote.clearCache();
  }

  private create(host: BrowserWindow): void {
    const view = new WebContentsView({ webPreferences: {
      session: this.session(), preload: this.options.preload, contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false, spellcheck: false, autoplayPolicy: 'no-user-gesture-required',
    } });
    view.setBackgroundColor('#080a0c');
    view.setVisible(false);
    host.contentView.addChildView(view);
    this.view = view; this.host = host;
    host.on('resize', this.relayout);
    host.webContents.on('did-start-navigation', this.hostNavigated);
    const contents = view.webContents;
    this.guard(contents);
    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      if (input.key === 'F11') { event.preventDefault(); this.toggleFullscreen(); }
      else if (input.key === 'Escape' && this.immersive && !this.htmlFullscreen) { event.preventDefault(); this.toggleFullscreen(false); }
    });
    contents.on('enter-html-full-screen', () => { this.htmlFullscreen = true; this.layout(); });
    contents.on('leave-html-full-screen', () => { this.htmlFullscreen = false; this.layout(); });
    // Only the side with focus gets the controller, so a game never moves while you use Nexus K.
    contents.on('focus', () => this.applyPage());
    contents.on('blur', () => this.applyPage());
    contents.on('did-finish-load', () => this.applyPage());
    contents.on('render-process-gone', () => { if (this.view === view) { this.stop(); this.options.ended(); } });
    void contents.loadURL(REMOTE_PLAY_URL).catch(() => undefined);
  }

  private layout(): void {
    const host = this.host, view = this.view;
    if (!host || host.isDestroyed() || !view || view.webContents.isDestroyed()) return;
    const full = this.immersive || this.htmlFullscreen;
    if (full) { const [width, height] = host.getContentSize(); view.setBounds({ x: 0, y: 0, width, height }); }
    else if (this.stage) view.setBounds(this.stage);
    view.setVisible(full || this.visible);
  }

  /** Tells the page whether to show the touch controller (on Xbox pages only) and whether it has the controller. */
  private applyPage(): void {
    const contents = this.view?.webContents;
    if (!contents || contents.isDestroyed()) return;
    const touch = this.touch && xboxPage(contents.getURL());
    void contents.executeJavaScript(`window.__nexusTouchController?.set(${JSON.stringify({ touch, muted: !contents.isFocused() })})`).catch(() => undefined);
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

  /** Keeps the stream, and any sign-in pop-up, on Microsoft's pages. */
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
