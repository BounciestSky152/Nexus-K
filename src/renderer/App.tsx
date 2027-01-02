import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { PartyStatus, socialReadiness } from './PartyStatus';
import { storePageState, storeRequested } from './store-pagination';
import { HomeGamePassSection, useRecentGamePassShelf } from './HomeGamePass';
import { NotificationBell, useNotifications } from './Notifications';
import { AccountOptions } from './AccountOptions';
import { SettingGroup, SettingHero, SettingRow, Switch } from './SettingsLayout';
import { Bell, Bug, Compass, Boxes, FileText, Gauge, Globe, Keyboard, SunMoon, Wine, ZoomIn } from 'lucide-react';
import { TouchKeyboard } from './TouchKeyboard';
import { layouts, padCommand, saveLayout, useBattery, useLayout, useLayoutPreference, viewportZoom } from './handheld';
import { StoreGenreTiles, StoreHero, StoreRail, genreLabel } from './StoreShelves';
import { chartTakesGenre, storeChartLabel, storeCharts, storeGenres, type StoreChart, type StoreCollectionRequest, type StoreGenre } from '../shared/store-collections';
import { ArrowDownToLine, Ban, Info, Check, ChevronDown, ChevronRight, ChevronUp, HardDriveDownload, CircleAlert, CircleUserRound, Clock3, Cog, Download, FolderOpen, Gamepad2, GitBranch, HardDrive, Home, Library, LoaderCircle, LogIn, MoreHorizontal, PackageCheck, Pause, Play, Plus, RefreshCw, RotateCcw, FlaskConical, ImageIcon, ArrowLeft, TriangleAlert, Rocket, Search, Settings2, Store, Sun, Moon, Palette, Tag, Sparkles, Star, Terminal, Trash2, X, Film, Layers, MonitorPlay, Battery, BatteryCharging, BatteryLow, Cloud, LayoutGrid } from 'lucide-react';
import type { AccountLibraryPage, AppSnapshot, CatalogProduct, CatalogSearchResult, DiagnosticLog, Game, GameContentPlan, GameLaunchOptions, Page, Settings } from '../shared/types';
import { nexusRuntimeUpdateAvailable, runtimeDisplay } from '../shared/runtime-display';
import { currentGamePassTier, gamePassTierLabels, gamePassTierRank, gamePassTiers, planIncludes, subscriptionBadge } from '../shared/subscription';
import { defaultLaunchTools, normalizeLaunchTools } from '../shared/launch-tools';
import { defaultFsr, fsrScales, type FsrSettings } from '../shared/fsr';
import type { ExperimentalUwpStatus, GameLaunchTools, GamePassTier } from '../shared/types';
import { PackageInstallProvider, usePackageInstall } from './PackageInstall';
import { defaultLibraryFilters, loadLibraryFilters, saveLibraryFilters, type LibraryFilters } from './library-preferences';
import { ReactiveBackground } from './ReactiveBackground';
import { liveBackgrounds, reactiveBackgrounds, defaultBackground, defaultTheme, isLight, readBackground, readTheme, saveBackground, saveTheme, themeAccents, themeModes, wantsDesktopGlass, windowGlass, type BackgroundPreference, type ThemePreference } from './theme';
import { InstallQueueShortcut, previewTasks } from './InstallQueueShortcut';
import { GamepadNavigation } from './GamepadNavigation';
import { onRemotePlayEnded, releaseRemotePlay, RemotePlayPage, useRemotePlayStreaming } from './RemotePlay';
import { PadGlyph } from './PadGlyph';
import { HandheldTour, startTour, useTourRequests } from './HandheldTour';
import { AccountSwitcher, ProfilePage, accountContextMenu, useAccountSwitcherRequests } from './Profile';
import { useDebugCode } from './debug-code';
import { onSteamDeck, usePadFamily } from './gamepads';
import { ConfirmationProvider, useConfirmation } from './Confirmation';
import { GameRemovalContents } from './GameRemovalContents';
import { GameDetails } from './GameDetails';
import { DownloadCancelDialog } from './DownloadCancelDialog';
import { KeyringSetup } from './KeyringSetup';
import type { DownloadCancelOptions, DownloadTask, UnfinishedInstall } from '../shared/types';
import { DownloadHero, etaSeconds, formatDuration, formatRate, queueBadge, queueLine } from './DownloadDetails';
import { GameArt } from './GameArt';
export type { LibraryFilters } from './library-preferences';

const emptySnapshot: AppSnapshot = {
  backend: {
    available: false, source: 'none', updateAvailable: false, checking: false, updating: false,
    externalRoot: '',
    capabilities: { commands: [], account: false, login: false, logout: false, download: false, streaming: false, run: false },
    prerequisites: { git: false, cargo: false, rustc: false, protoc: false },
  },
  runtime: {
    installed: false, checking: false, updating: false,
    runtimeRoot: '', artifactAvailable: false,
    prerequisites: { gh: false, authenticated: false, tar: false, sha512sum: false },
  },
  games: [], downloads: [],
  settings: {
    installRoot: '', market: 'neutral', parallelDownloads: 4, winePath: '',
    externalXodusRoot: '', runtimeRoot: '', verboseLogs: false,
  },
  auth: { running: false, stored: null, note: '' },
};

type Toast = { kind: 'success' | 'error' | 'info'; message: string };
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/^Error invoking remote method '[^']+': Error:\s*/, '');
}

function StatusDot({ tone = 'green' }: { tone?: 'green' | 'amber' | 'red' }) {
  return <span className={`status-dot ${tone}`} />;
}

/** The launcher card's status line, including when Stable offers a release it is holding back. */
export function launcherNote(update?: AppSnapshot['launcherUpdate']): string {
  let held = '';
  if (update?.heldVersion && update.heldUntil) {
    const at = new Date(update.heldUntil);
    held = `Version ${update.heldVersion} comes to Stable on ${at.toLocaleDateString(undefined, { weekday: 'short' })} at ${at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.`;
  }
  if (update?.latestVersion) return `Version ${update.latestVersion} is available.${held ? ` ${held}` : ''}`;
  return held || 'Check GitHub for launcher updates.';
}

export function GameTitle({ title }: { title: string }) {
  return <strong title={title}>{title}</strong>;
}

function NavItem({ active, icon, label, badge, onClick, autoSelect = false }: {
  active: boolean; icon: React.ReactNode; label: string; badge?: number; onClick: () => void; autoSelect?: boolean;
}) {
  return <button className={`nav-item ${active ? 'active' : ''}`} data-gamepad-auto-select={autoSelect ? '' : undefined} onClick={onClick}>
    {icon}<span>{label}</span>{badge ? <b>{badge}</b> : null}
  </button>;
}

export function Sidebar({ data, page, go, openGame }: { data: AppSnapshot; page: Page; go: (page: Page) => void; openGame?: (id: string) => void }) {
  const account = data.auth.gamertag ?? data.auth.username ?? (data.auth.stored === true ? 'Microsoft account' : 'Sign in');
  return <aside className="sidebar">
    <button className="account-summary" aria-current={page === 'profile' ? 'page' : undefined} title={`${account}: your profile. Right-click to switch accounts.`} onClick={() => go('profile')} onContextMenu={accountContextMenu}><AccountAvatar auth={data.auth} /><span><strong>{account}</strong><AccountMembership auth={data.auth} /></span><ChevronRight /></button>
    <nav><NavItem autoSelect active={page === 'home'} icon={<Home />} label="Home" onClick={() => go('home')} /><NavItem autoSelect active={page === 'library'} icon={<Library />} label="My Library" onClick={() => go('library')} /><NavItem autoSelect active={page === 'store'} icon={<Store />} label="Store" onClick={() => go('store')} /><NavItem autoSelect active={page === 'remote-play'} icon={<MonitorPlay />} label="Remote Play" onClick={() => go('remote-play')} /></nav>
    {data.games.length > 0 ? <div className="recents"><span>Most recent</span>{data.games.slice(0, 5).map(game => <button key={game.id} onClick={() => openGame ? openGame(game.id) : go('library')}><Cover game={game} /><GameTitle title={game.title} /></button>)}</div> : null}
    <div className="sidebar-bottom"><NavItem active={page === 'settings'} icon={<Cog />} label="Settings" onClick={() => go('settings')} /><InstallQueueShortcut downloads={data.downloads} games={data.games} active={page === 'downloads'} openQueue={() => go('downloads')} /></div>
  </aside>;
}

const handheldPages: [Page, string, ReactNode][] = [['home', 'Home', <Home />], ['library', 'Library', <Library />], ['store', 'Store', <Store />], ['remote-play', 'Remote Play', <MonitorPlay />]];

/** Handheld mode's top bar: the account, the page tabs that LB and RB switch, and downloads. */
export function HandheldBar({ data, page, go }: { data: AppSnapshot; page: Page; go: (page: Page) => void }) {
  const account = data.auth.gamertag ?? data.auth.username ?? (data.auth.stored === true ? 'Microsoft account' : 'Sign in');
  const tasks = previewTasks(data.downloads), current = tasks[0];
  const progress = current && current.progress !== null && Number.isFinite(current.progress) ? Math.round(Math.max(0, Math.min(100, current.progress))) : undefined;
  const downloads = current ? `Downloads: ${tasks.length} in the queue${progress === undefined ? '' : `, ${progress}%`}` : 'Downloads';
  return <div className="handheld-bar">
    <button className={`handheld-account${page === 'profile' ? ' active' : ''}`} title={account} aria-label={`${account}: your profile`} onClick={() => go('profile')} onContextMenu={accountContextMenu}><AccountAvatar auth={data.auth} /></button>
    <PadGlyph button="lb" hidden />
    <nav className="handheld-tabs" aria-label="Pages">{handheldPages.map(([id, label, icon]) => <NavItem key={id} autoSelect active={page === id} icon={icon} label={label} onClick={() => go(id)} />)}</nav>
    <PadGlyph button="rb" hidden />
    <button className={`handheld-downloads${page === 'downloads' ? ' active' : ''}${current ? ' busy' : ''}`} title={downloads} aria-label={downloads} onClick={() => go('downloads')}><ArrowDownToLine />{current ? <span>{progress === undefined ? tasks.length : `${progress}%`}</span> : null}</button>
  </div>;
}

function useClock(): string {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 15_000); return () => window.clearInterval(timer); }, []);
  return now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** Handheld mode's button guide. B and Y can also be tapped; the time and battery sit on the right. */
export function HandheldGuide({ page }: { page: Page }) {
  const time = useClock(), battery = useBattery(), streaming = useRemotePlayStreaming(), keys = usePadFamily() === 'keyboard';
  const search = page === 'library' || page === 'store';
  return <footer className="handheld-guide" aria-label="Controller buttons">
    <span className="guide-hint"><PadGlyph button="a" />Select</span>
    <button type="button" className="guide-hint" data-gamepad-skip onClick={() => padCommand('back')}><PadGlyph button="b" />Back</button>
    {page === 'library' ? <span className="guide-hint"><PadGlyph button="x" />Options</span> : null}
    {search ? <button type="button" className="guide-hint" data-gamepad-skip onClick={() => padCommand('search')}><PadGlyph button="y" />Search</button> : null}
    <span className="guide-hint"><PadGlyph button="lb" /><PadGlyph button="rb" />Switch tabs</span>
    {page === 'remote-play' && streaming && !keys ? <span className="guide-hint"><PadGlyph button="view" /><PadGlyph button="menu" />Back to Nexus K</span> : null}
    <span className="guide-status">
      {battery ? <span className="guide-battery" aria-label={`Battery ${Math.round(battery.level * 100)}%${battery.charging ? ', charging' : ''}`}>{battery.charging ? <BatteryCharging /> : battery.level <= 0.2 ? <BatteryLow /> : <Battery />}{Math.round(battery.level * 100)}%</span> : null}
      <time>{time}</time>
    </span>
  </footer>;
}

function AccountMembership({ auth }: { auth: AppSnapshot['auth'] }) {
  const label = auth.stored === true ? subscriptionBadge(auth.subscription) : undefined;
  if (label) return <small className="account-membership" title={`Subscription verified ${new Date(auth.subscription!.checkedAt).toLocaleString()}`}>{label}</small>;
  return auth.stored === true ? null : <small>{auth.stored === false ? 'Not signed in' : 'Status unavailable'}</small>;
}

function AccountAvatar({ auth, large = false }: { auth: AppSnapshot['auth']; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [auth.avatarDataUrl]);
  return <div className={`account-avatar${large ? ' large' : ''}`}>
    {auth.avatarDataUrl && !failed ? <img src={auth.avatarDataUrl} alt="Xbox profile picture" onError={() => setFailed(true)} /> : <CircleUserRound />}
  </div>;
}

export { applySavedTheme } from './theme';

function useTheme(): [ThemePreference, (theme: ThemePreference) => void] {
  const [theme, setTheme] = useState<ThemePreference>(() => typeof window === 'undefined' ? defaultTheme : readTheme());
  useEffect(() => { const sync = () => setTheme(readTheme()); window.addEventListener('xodus-theme', sync); return () => window.removeEventListener('xodus-theme', sync); }, []);
  return [theme, saveTheme];
}

function ThemeToggle() {
  const [theme, save] = useTheme();
  const light = typeof window !== 'undefined' && isLight(theme.mode);
  return <button className="theme-toggle" title={light ? 'Dark mode' : 'Light mode'} aria-label={light ? 'Switch to dark mode' : 'Switch to light mode'} onClick={() => save({ ...theme, mode: light ? 'dark' : 'light' })}>{light ? <Moon /> : <Sun />}</button>;
}

function useBackground(): BackgroundPreference {
  const [background, setBackground] = useState<BackgroundPreference>(() => typeof window === 'undefined' ? defaultBackground : readBackground());
  useEffect(() => { const sync = () => setBackground(readBackground()); window.addEventListener('xodus-background', sync); return () => window.removeEventListener('xodus-background', sync); }, []);
  return background;
}

/** Whether a video background should be heard: its sound is on, the window is showing and no game is running. */
export const backgroundSound = (background: BackgroundPreference, hidden: boolean, gameRunning: boolean) =>
  background.kind === 'video' && Boolean(background.video) && background.audio && background.motion && background.volume > 0 && !hidden && !gameRunning;

/** The dynamic or video background drawn behind the launcher (Settings > Appearance). */
export function AppBackground({ gameRunning = false }: { gameRunning?: boolean }) {
  const background = useBackground();
  const video = useRef<HTMLVideoElement>(null);
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden);
  useEffect(() => { const sync = () => setHidden(document.hidden); document.addEventListener('visibilitychange', sync); return () => document.removeEventListener('visibilitychange', sync); }, []);
  const sound = backgroundSound(background, hidden, gameRunning);
  // Frosted glass needs a see-through window, which Nexus K can only create when it starts.
  const glass = wantsDesktopGlass(background);
  useEffect(() => { void window.launcher?.setWindowGlass?.(glass)?.catch(() => undefined); }, [glass]);
  // React only sets `muted` when the element is created, so sound is switched on the element itself.
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.volume = background.volume / 100;
    element.muted = !sound;
    if (sound && element.paused) void element.play().catch(() => { element.muted = true; });
  }, [sound, background.volume, background.video]);
  if (background.kind === 'none') return null;
  return <div className="app-background" aria-hidden="true">
    {background.kind === 'video' && background.video
      ? <video ref={video} key={background.video} src={background.video} autoPlay={background.motion} loop muted playsInline />
      : background.kind === 'image' && background.image ? <img className="background-image" src={background.image} alt="" />
      : reactiveBackgrounds.includes(background.kind) ? <ReactiveBackground kind={background.kind} motion={background.motion} />
      : <div className={`ambient ambient-${background.kind}`} />}
  </div>;
}

const overlayShortcutOptions: [string, string][] = [['Shift+Tab', 'Shift+Tab'], ['Shift+F1', 'Shift+F1'], ['Control+Shift+O', 'Ctrl+Shift+O'], ['Super+Escape', 'Super+Esc'], ['F12', 'F12'], ['', 'Off']];

const interfaceSizes: [string, string][] = [['85', 'Smaller'], ['100', 'Default'], ['115', 'Large'], ['130', 'Larger'], ['150', 'Largest']];

export function AppearanceSettings({ settings }: { settings?: Settings } = {}) {
  const [theme, save] = useTheme();
  const background = useBackground();
  const layout = useLayoutPreference();
  const [scale, setScale] = useState(settings?.interfaceScale ?? 100);
  useEffect(() => setScale(settings?.interfaceScale ?? 100), [settings?.interfaceScale]);
  const [videoError, setVideoError] = useState('');
  const [importing, setImporting] = useState(false);
  const setBackground = (patch: Partial<BackgroundPreference>) => saveBackground({ ...background, ...patch });
  const glassMode = useMemo(() => typeof window === 'undefined' ? 'off' : windowGlass(), []);
  async function importMedia(kind: 'video' | 'image') {
    setImporting(true); setVideoError('');
    try {
      const url = kind === 'video' ? await window.launcher.importBackgroundVideo() : await window.launcher.importBackgroundImage();
      if (url) { setBackground(kind === 'video' ? { kind, video: url } : { kind, image: url }); setPicked(undefined); }
    } catch (error) { setVideoError(errorMessage(error)); }
    finally { setImporting(false); }
  }
  async function removeMedia(kind: 'video' | 'image') {
    setBackground(kind === 'video' ? { kind: 'none', video: undefined } : { kind: 'none', image: undefined });
    await (kind === 'video' ? window.launcher.removeBackgroundVideo() : window.launcher.removeBackgroundImage()).catch(() => undefined);
  }
  // Off, Image and Video are the main choices; every live background is in its own subsection.
  const live = liveBackgrounds.some(([kind]) => kind === background.kind);
  const [liveOpen, setLiveOpen] = useState(live);
  // Image or Video picked before anything is imported: show its Import button without switching the background yet.
  const [picked, setPicked] = useState<'image' | 'video'>();
  const mainChoice: 'none' | 'image' | 'video' | 'live' = picked ?? (live ? 'live' : background.kind === 'image' || background.kind === 'video' ? background.kind : 'none');
  const chooseMain = (choice: typeof mainChoice) => {
    setPicked(undefined);
    if (choice === 'live') { setLiveOpen(true); if (!live) setBackground({ kind: 'fusion' }); return; }
    setLiveOpen(false);
    if (choice === 'image' && !background.image || choice === 'video' && !background.video) { setPicked(choice); return; }
    setBackground({ kind: choice });
  };
  const mainChoices: [typeof mainChoice, string][] = [['none', 'Off'], ['image', 'Image'], ['video', 'Video'], ['live', 'Live backgrounds']];
  const saveScale = (value: string) => { const interfaceScale = Number(value); setScale(interfaceScale); void window.launcher.updateSettings({ interfaceScale }).catch(() => setScale(settings?.interfaceScale ?? 100)); };
  const glassNote = background.kind === 'none'
    ? 'Lower it to turn menus, cards and the sidebar into frosted glass that blurs whatever is behind them.'
    : 'Lower it to let more of the background show through menus, cards and the sidebar.';
  return <div className="set-stack appearance-settings">
    <SettingGroup title="Look">
      <SettingRow icon={<SunMoon />} title="Theme" detail="Match system follows your desktop's light or dark setting.">
        <FilterPills label="Theme" value={theme.mode} options={themeModes} change={mode => save({ ...theme, mode })} />
      </SettingRow>
      <SettingRow icon={<Palette />} title="Accent color" detail="Buttons, highlights and the selected tile." stack>
        <div className="accent-swatches" role="radiogroup" aria-label="Accent color">{themeAccents.map(([accent, label, color]) =>
          <button key={accent} role="radio" aria-checked={theme.accent === accent} className={theme.accent === accent ? 'active' : ''} title={label}
            style={{ '--swatch': color } as React.CSSProperties} onClick={() => save({ ...theme, accent })}><i />{label}</button>)}
          <label role="radio" aria-checked={theme.accent === 'custom'} className={`custom-swatch ${theme.accent === 'custom' ? 'active' : ''}`} title="Pick any color"
            style={{ '--swatch': theme.customAccent ?? '#65a945' } as React.CSSProperties}>
            <i />Custom
            <input type="color" aria-label="Custom accent color" value={theme.customAccent ?? '#65a945'} onChange={event => save({ ...theme, accent: 'custom', customAccent: event.target.value.toLowerCase() })} />
          </label></div>
      </SettingRow>
    </SettingGroup>
    <SettingGroup title="Layout and size">
      <SettingRow icon={<LayoutGrid />} title="Layout" detail="Handheld is built for controllers and touch screens: page tabs that LB and RB switch, a button guide along the bottom and an on-screen keyboard. Auto uses it on a Steam Deck, ROG Ally, Legion Go or other handheld, and in Steam's Gaming Mode.">
        <FilterPills label="Layout" value={layout} options={layouts} change={saveLayout} />
      </SettingRow>
      <SettingRow icon={<ZoomIn />} title="Interface size" detail="Nexus K already grows with the window on large and high-resolution screens. This makes everything larger or smaller on top of that." stack>
        <FilterPills label="Interface size" value={String(scale)} options={interfaceSizes} change={saveScale} />
      </SettingRow>
    </SettingGroup>
    <SettingGroup title="Background" className="background-options">
      <SettingRow icon={<ImageIcon />} title="Wallpaper" detail="An image, a video or a live background behind the whole launcher." stack>
        <FilterPills label="Background" value={mainChoice} options={mainChoices} change={chooseMain} />
      </SettingRow>
      {mainChoice === 'image' ? <SettingRow title={background.image ? 'Your image' : 'Choose an image'} detail="PNG, JPEG, WebP or GIF. Nexus K keeps its own copy.">
        <button className="secondary" disabled={importing} onClick={() => void importMedia('image')}>{importing ? <LoaderCircle className="spin" /> : <ImageIcon />}{background.image ? 'Replace image' : 'Import image'}</button>
        {background.image ? <button className="secondary" onClick={() => void removeMedia('image')}><Trash2 />Remove image</button> : null}
      </SettingRow> : null}
      {mainChoice === 'video' ? <>
        <SettingRow title={background.video ? 'Your video' : 'Choose a video'} detail="It loops behind the launcher and pauses while a game runs.">
          <button className="secondary" disabled={importing} onClick={() => void importMedia('video')}>{importing ? <LoaderCircle className="spin" /> : <Film />}{background.video ? 'Replace video' : 'Import video'}</button>
          {background.video ? <button className="secondary" onClick={() => void removeMedia('video')}><Trash2 />Remove video</button> : null}
        </SettingRow>
        {background.video ? <SettingRow title="Play sound" detail="Plays the video's own sound while the launcher is showing (with Motion on). It goes quiet while a game is running or the window is hidden.">
          <Switch label="Play sound" checked={background.audio} onChange={audio => setBackground({ audio })} />
        </SettingRow> : null}
        {background.video && background.audio ? <SettingRow title="Volume">
          <label className="set-slider"><input type="range" min={0} max={100} step={5} value={background.volume} aria-label="Volume" aria-valuetext={`${background.volume}%`} onChange={event => setBackground({ volume: Number(event.target.value) })} /><output>{background.volume}%</output></label>
        </SettingRow> : null}
      </> : null}
      {mainChoice === 'live' || liveOpen ? <div className="set-row stack live-row">
        <details className="live-backgrounds" open={liveOpen} onToggle={event => setLiveOpen((event.target as HTMLDetailsElement).open)}>
          <summary>Live backgrounds</summary>
          <p className="muted-text">Drawn live. Reactive ones follow your pointer and pulse when you click, press keys or move between items with a controller.</p>
          <div className="live-background-grid" role="radiogroup" aria-label="Live background">{liveBackgrounds.map(([kind, label, note]) =>
            <button key={kind} type="button" role="radio" aria-checked={background.kind === kind} className={background.kind === kind ? 'active' : ''} onClick={() => { setPicked(undefined); setBackground({ kind }); }}>
              <i className={`live-swatch live-swatch-${kind}`} /><strong>{label}</strong><small>{note}</small></button>)}</div>
        </details>
      </div> : null}
      {background.kind !== 'none' ? <SettingRow title="Dim" detail="Darkens the wallpaper so text stays easy to read.">
        <label className="set-slider"><input type="range" min={0} max={90} step={5} value={background.dim} aria-label="Dim" aria-valuetext={`${background.dim}%`} onChange={event => setBackground({ dim: Number(event.target.value) })} /><output>{background.dim}%</output></label>
      </SettingRow> : null}
      <SettingRow title="Panel opacity" detail={glassNote}>
        <label className="set-slider" title={glassNote}><input type="range" min={20} max={100} step={5} value={background.panels} aria-label="Panel opacity" aria-valuetext={`${background.panels}%`} onChange={event => setBackground({ panels: Number(event.target.value) })} /><output>{background.panels}%</output></label>
      </SettingRow>
      {background.kind !== 'none' ? <SettingRow title="Motion" detail="Animates live backgrounds and plays videos. Turn it off for a still picture.">
        <Switch label="Motion" checked={background.motion} onChange={motion => setBackground({ motion })} />
      </SettingRow> : null}
      {background.kind === 'none' && glassMode !== 'unsupported' ? <SettingRow title="Show my desktop behind Nexus K" detail={!wantsDesktopGlass(background)
        ? 'Makes the Nexus K window itself see-through, so your desktop shows behind the frosted panels. Lower Panel opacity to see more of it.'
        : glassMode === 'off' ? 'Your desktop shows behind Nexus K after it restarts.'
        : glassMode === 'blurred' ? 'Your desktop shows behind Nexus K, blurred like frosted glass.' : "Your desktop shows behind Nexus K. It doesn't blur windows, so Nexus K fogs the glass more itself."}>
        {wantsDesktopGlass(background) && glassMode === 'off' ? <button className="secondary" onClick={() => void window.launcher.relaunchLauncher().catch(error => setVideoError(errorMessage(error)))}><RotateCcw />Restart now</button> : null}
        <Switch label="Show my desktop behind Nexus K" checked={background.desktop} onChange={desktop => setBackground({ desktop })} />
      </SettingRow> : null}
    </SettingGroup>
    {videoError ? <p className="error-text">{videoError}</p> : null}
  </div>;
}

export function ExperimentalUwpSettings({ settings, refresh }: { settings: Settings; refresh: () => void }) {
  const enabled = settings.experimentalUwp === true;
  const [status, setStatus] = useState<ExperimentalUwpStatus>();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    void window.launcher.experimentalUwpStatus().then(setStatus, () => undefined);
    return window.launcher.onExperimentalUwpStatus(setStatus);
  }, []);
  async function run(task: () => Promise<ExperimentalUwpStatus>) {
    setBusy(true); setError('');
    try { setStatus(await task()); refresh(); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }
  return <SettingGroup title="Experimental" className="experimental-uwp-card">
    <SettingRow icon={<FlaskConical />} title={<>Experimental UWP Mode <span className={`status-label ${enabled ? 'ready' : 'off'}`}><StatusDot tone={enabled ? 'amber' : 'red'} />{enabled ? 'On' : 'Off'}</span></>}
      detail={<>Installs older UWP and Windows 8 games straight from the Store and runs them with <a href="https://github.com/geoffwoollams/wine-pogue" target="_blank" rel="noreferrer">wine-pogue</a>, a patched Wine. Look for the <strong>UWP</strong> tag in the Store. For a UWP game already on your PC, choose <strong>Use Experimental UWP Mode</strong> in its settings.{status?.installed ? ` Installed: ${status.version}.` : ''}</>}>
      {enabled
        ? <><button className="secondary" disabled={busy} onClick={() => void run(() => window.launcher.disableExperimentalUwp(false))}>Turn off</button>
          <button className="secondary" disabled={busy || !status?.installed} onClick={() => void run(() => window.launcher.disableExperimentalUwp(true))}><Trash2 />Turn off and remove wine-pogue</button></>
        : <button className="secondary" disabled={busy} onClick={() => setConfirming(true)}>{busy ? <LoaderCircle className="spin" /> : <FlaskConical />}Turn on…</button>}
    </SettingRow>
    {busy && status?.phase ? <p role="status" className="set-row-status muted-text"><LoaderCircle className="spin" />{status.phase}</p> : null}
    {error || status?.error ? <p className="set-row-status error-text" role="alert">{error || status?.error}</p> : null}
    {confirming ? <UwpModeDialog heading="Turn on Experimental UWP Mode?" confirmLabel="Turn on" cancel={() => setConfirming(false)}
      confirm={() => { setConfirming(false); void run(() => window.launcher.enableExperimentalUwp()); }} /> : null}
  </SettingGroup>;
}

/** The warning shown before Experimental UWP Mode is turned on, from Settings or from a Store install. */
export function UwpModeDialog({ heading, confirmLabel, cancel, confirm }: { heading: string; confirmLabel: string; cancel: () => void; confirm: () => void }) {
  const [understood, setUnderstood] = useState(false);
  // On the page, not inside the Settings card: the card clips what it holds, so the box showed cut off inside it.
  return createPortal(<div className="dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) cancel(); }}>
    <section className="game-dialog experimental-uwp-dialog" role="alertdialog" aria-modal="true" aria-labelledby="uwp-confirm-title">
      <h2 id="uwp-confirm-title"><TriangleAlert />{heading}</h2>
      <ul>
        <li><strong>Not tested.</strong> Experimental UWP Mode hasn't been tested with Nexus K. Games may not start, may crash, or may lose saves.</li>
        <li><strong>Online games could get you banned.</strong> wine-pogue answers Xbox Live and Store licence checks on your PC instead of Microsoft's servers. Online services or anti-cheat may treat that as tampering and ban the account.</li>
        <li>It downloads wine-pogue (about 160 MB) from its GitHub releases and checks it against the release's SHA-256. Nexus K only downloads games your account owns, or free ones.</li>
      </ul>
      <label className="tool-checkbox"><input type="checkbox" checked={understood} onChange={event => setUnderstood(event.target.checked)} /><span>I understand this is untested and could get my account banned in online games.</span></label>
      <div className="dialog-actions">
        <button className="secondary" data-gamepad-cancel onClick={cancel}>Cancel</button>
        <button className="secondary danger" disabled={!understood} onClick={confirm}>{confirmLabel}</button>
      </div>
    </section>
  </div>, document.body);
}

export function OverlaySettings({ settings, saveSettings }: { settings: Settings; saveSettings: (patch: Partial<Settings>) => void }) {
  const shortcut = settings.overlayShortcut ?? 'Shift+Tab';
  const label = overlayShortcutOptions.find(([value]) => value === shortcut)?.[1] ?? shortcut;
  const [system, setSystem] = useState<Awaited<ReturnType<typeof window.launcher.overlaySystem>>>();
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string }>();
  const [copied, setCopied] = useState(false);
  useEffect(() => { void window.launcher.overlaySystem().then(setSystem, () => undefined); }, []);
  const desktopName = system?.desktop === 'kde' ? 'KDE Plasma' : system?.desktop === 'gnome' ? 'GNOME' : 'your desktop';
  async function askAgain() {
    setStatus(undefined);
    try {
      const grabbed = await window.launcher.overlayRebind();
      setStatus(grabbed
        ? { kind: 'ok', text: system?.session === 'wayland' ? `Asked ${desktopName} for ${label} again. If a shortcut prompt appears, accept or change the key there. The key works for the next 2 minutes even without a game, so you can try it.` : `${label} is registered again. Try it now; it works for the next 2 minutes even without a game.` }
        : { kind: 'error', text: `${desktopName === 'your desktop' ? 'Your desktop' : desktopName} did not give Nexus ${label}. Another app may use it: pick another key, change it in the system shortcut settings, or bind the command below.` });
    } catch (error) { setStatus({ kind: 'error', text: errorMessage(error) }); }
  }
  const [confirmReset, setConfirmReset] = useState(false);
  async function resetOverlay() {
    if (!confirmReset) { setConfirmReset(true); setTimeout(() => setConfirmReset(false), 4000); return; }
    setConfirmReset(false);
    setStatus(undefined);
    try {
      const result = await window.launcher.overlayReset();
      saveSettings({ overlayShortcut: 'Shift+Tab' });
      setStatus({ kind: 'ok', text: `Overlay settings cleared and set back to Shift+Tab.${result.cleared ? ` Removed ${result.cleared} old Nexus ${result.cleared === 1 ? 'entry' : 'entries'} from KDE shortcuts (a backup was kept); sign out and back in if Plasma still shows the old key.` : ''}` });
    } catch (error) { setStatus({ kind: 'error', text: errorMessage(error) }); }
  }
  async function openSystem() {
    setStatus(undefined);
    try { await window.launcher.openSystemShortcuts(); setStatus({ kind: 'ok', text: system?.desktop === 'kde' ? 'Opened Shortcuts. Find Nexus K (or add it with Add Application) and set the key for Toggle Kilohertz overlay.' : 'Opened keyboard settings. Add a custom shortcut that runs the command below.' }); }
    catch (error) { setStatus({ kind: 'error', text: errorMessage(error) }); }
  }
  const command = system?.command ?? 'xodus-nexus-k --toggle-overlay';
  return <div className="set-stack overlay-settings">
    <SettingHero icon={<Layers />} overline="Kilohertz" title={shortcut ? <>Press <kbd>{label}</kbd> in game</> : 'Shortcut off'}
      detail={shortcut
        ? <>{settings.overlayAlways ? 'While Nexus K is open' : 'While a game is running'}, the overlay opens on top of it: play time, achievements, friends, messages and party.</>
        : 'The overlay shortcut is off. You can still open the overlay with the button below or the command.'}>
      <div className="button-row">
        <button className="primary" onClick={() => void window.launcher.overlayShow()}><Layers />Open overlay now</button>
      </div>
    </SettingHero>
    <SettingGroup title="Shortcut">
      <SettingRow icon={<Keyboard />} title="Key" detail="Pick the key that opens and closes the overlay." stack>
        <FilterPills label="Overlay shortcut" value={shortcut} options={overlayShortcutOptions} change={overlayShortcut => saveSettings({ overlayShortcut })} />
      </SettingRow>
      <SettingRow icon={<Gamepad2 />} title="Also in games started from GOG Galaxy, Steam or anywhere else"
        detail={settings.overlayAlways && shortcut
          ? "Nexus K must be open (it can be minimised). GOG Galaxy and Steam use Shift+Tab for their own overlays, so pick another key if theirs gets in the way. Play time and achievements only show for Nexus K's own games; friends, messages and party work everywhere."
          : "Nexus K holds the key the whole time it's open, so no other app can use it."}>
        <Switch label="Also in games started from GOG Galaxy, Steam or anywhere else" disabled={!shortcut} checked={settings.overlayAlways === true} onChange={overlayAlways => saveSettings({ overlayAlways })} />
      </SettingRow>
      <SettingRow icon={<RefreshCw />} title="Key not working?" detail="Release the key and ask your desktop for it again. It then works for 2 minutes even without a game, so you can try it.">
        <button className="secondary" disabled={!shortcut} onClick={() => void askAgain()} title="Release and register the shortcut again so your desktop asks for it.">Ask the system again</button>
        {system?.canOpenSettings ? <button className="secondary" onClick={() => void openSystem()}><Settings2 />Open {desktopName} shortcuts</button> : null}
      </SettingRow>
      {status ? <p className={`set-row-status ${status.kind === 'error' ? 'error-text' : 'muted-text'}`} role="status">{status.text}</p> : null}
    </SettingGroup>
    <SettingGroup title="Any desktop or window manager" note={system ? `Detected: ${desktopName} on ${system.session === 'unknown' ? 'an unknown session' : system.session === 'wayland' ? 'Wayland' : 'X11'}.` : undefined}>
      <SettingRow icon={<Terminal />} title="Overlay command" stack detail={system?.session === 'wayland' && system.desktop === 'other'
        ? 'Some Wayland window managers (Sway, Hyprland, niri and others) do not pass global shortcuts to apps. Bind this command to a key in your window manager instead:'
        : 'If the shortcut does not reach Nexus, bind this command to a key in your desktop or window manager:'}>
        <div className="overlay-command"><code>{command}</code>
          <button className="secondary" onClick={() => { void navigator.clipboard.writeText(command).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>{copied ? <Check /> : null}{copied ? 'Copied' : 'Copy'}</button></div>
      </SettingRow>
    </SettingGroup>
    <SettingGroup title="Pop-ups">
      <SettingRow icon={<Bell />} title="Tell me when a friend comes online" detail="Over the game while you play, as a desktop notification otherwise.">
        <Switch label="Tell me when a friend comes online" checked={settings.friendOnlineAlerts !== false} onChange={friendOnlineAlerts => saveSettings({ friendOnlineAlerts })} />
      </SettingRow>
    </SettingGroup>
    <SettingGroup title="Troubleshooting">
      <SettingRow icon={<RotateCcw />} title="Reset overlay settings" detail="Forget the saved key, release it, close the overlay window and clear old Nexus entries from the desktop's shortcut settings.">
        <button className={`secondary overlay-reset${confirmReset ? ' danger' : ''}`} onClick={() => void resetOverlay()}>{confirmReset ? 'Click again to reset' : 'Reset'}</button>
      </SettingRow>
    </SettingGroup>
  </div>;
}

export function TopStatus({ data, go, openGame }: { data: AppSnapshot; go: (page: Page) => void; openGame?: (id: string) => void }) {
  const notifications = useNotifications(data);
  const restart = data.launcherUpdate?.restartRequired;
  const updates = [
    data.launcherUpdate?.latestVersion && !restart ? `Launcher ${data.launcherUpdate.latestVersion}` : '',
    data.backend.releaseAvailable && data.backend.updateAvailable ? `Backend ${data.backend.releaseVersion ?? ''}`.trim() : '',
    nexusRuntimeUpdateAvailable(data.runtime) ? `Runtime ${data.runtime.nexusVersion?.replace(/^runtime-/, '') ?? ''}`.trim() : '',
  ].filter(Boolean);
  const updateTitle = [restart ? 'Restart to finish launcher update.' : '', updates.length ? `Available updates: ${updates.join(', ')}` : ''].filter(Boolean).join(' ');
  return <div className="top-status">
    <NotificationBell notices={notifications.notices} failed={notifications.failed} unsupported={notifications.unsupported} onSelect={notice => {
      notifications.acknowledge(notice);
      // Chats live in the overlay; an update opens its game in the library.
      if (notice.kind === 'message') void window.launcher.overlayShow().catch(() => {});
      else if (openGame) openGame(notice.target); else go('library');
    }} />
    <PartyStatus readiness={socialReadiness(data)} />
    {updates.length || restart ? <button className="update-notice" title={updateTitle} aria-label={updateTitle} onClick={() => { showSettingsSection(restart || data.launcherUpdate?.latestVersion ? 'general' : data.backend.releaseAvailable && data.backend.updateAvailable ? 'backend' : 'runtime'); go('settings'); }}><ArrowDownToLine /><strong>{restart ? 'Restart available' : 'Update available'}</strong></button> : null}
    <StatusDot tone={data.backend.available ? 'green' : 'red'} /><span className="backend-status">{data.backend.available ? 'Xodus ready' : 'Backend offline'}</span><ThemeToggle /><button title="Settings" onClick={() => go('settings')}><Settings2 /></button>
  </div>;
}

export function DiagnosticDialog({ log, close, revealFile, copyLog }: { log: DiagnosticLog; close: () => void; revealFile?: () => Promise<void>; copyLog?: () => Promise<void> }) {
  const [copyStatus, setCopyStatus] = useState('Copy log');
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [fileError, setFileError] = useState(false);
  async function copy() {
    setCopying(true); setCopyError(''); setCopyStatus('Copy log');
    try {
      if (copyLog) await copyLog();
      else if (!log.truncated) await navigator.clipboard.writeText(log.content);
      else throw Error('The full log is no longer available.');
      setCopyStatus('Copied');
    } catch (error) {
      setCopyError(error instanceof Error && error.message.includes('too large for the clipboard')
        ? 'This log is too large for the clipboard. Use Show log file to attach the complete file.'
        : 'Could not copy the complete log. Try again or use Show log file.');
    } finally { setCopying(false); }
  }
  return <div className="dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}><section className="game-dialog diagnostic-dialog" role="dialog" aria-modal="true" aria-label="Diagnostic log"><h2>{log.name}</h2><p>Private diagnostic log, review before sharing.{log.truncated ? ' Preview shows the most recent 512 KiB. Copy log copies the complete file.' : ''}</p><pre>{log.content || 'The log is empty.'}</pre>{fileError ? <p role="alert">The log file is no longer available.</p> : null}{copyError ? <p role="alert">{copyError}</p> : null}<div className="dialog-actions">{revealFile ? <button className="secondary" onClick={() => { setFileError(false); void revealFile().catch(() => setFileError(true)); }}>Show log file</button> : null}<button className="secondary" disabled={copying} onClick={() => void copy()}>{copying ? 'Copying…' : copyStatus}</button><button className="secondary" data-gamepad-cancel onClick={close}>Close</button></div></section></div>;
}

export function BackendLogButton({ toast }: { toast: (value: Toast) => void }) {
  const [log, setLog] = useState<DiagnosticLog>();
  const [loading, setLoading] = useState(false);
  return <>
    <button className="secondary" disabled={loading} onClick={async () => {
      setLoading(true);
      try { setLog(await window.launcher.readBackendDiagnosticLog()); }
      catch { toast({ kind: 'error', message: 'Backend diagnostics could not be opened safely.' }); }
      finally { setLoading(false); }
    }}>{loading ? <LoaderCircle className="spin" /> : <Terminal />}Open backend diagnostic log</button>
    {log ? <DiagnosticDialog log={log} close={() => setLog(undefined)} /> : null}
  </>;
}

export function Cover({ game, className = '', variant = 'cover' }: { game: Game; className?: string; variant?: 'cover' | 'hero' }) {
  const sources = [...new Set([variant === 'hero' ? game.heroUrl : undefined, game.coverUrl, game.coverDataUrl].filter((url): url is string => Boolean(url)))];
  const key = sources.join('\n');
  const [failure, setFailure] = useState({ key: '', index: 0 });
  const index = failure.key === key ? failure.index : 0;
  const art = sources[index];
  if (art) return <img className={`game-cover ${art === game.coverDataUrl ? 'cover-local' : 'cover-store'} ${className}`} src={art} alt={`${game.title} artwork`} onError={() => setFailure({ key, index: index + 1 })} />;
  return <div className={`cover-placeholder ${className}`}><Gamepad2 /></div>;
}

function SectionTitle({ title, action, onClick, children }: { title: string; action?: string; onClick?: () => void; children?: React.ReactNode }) {
  return <div className="section-title"><h2>{title}</h2>{action && onClick ? <button onClick={onClick}>{action}<ChevronRight /></button> : null}{children}</div>;
}

function useGameLaunchOptions(game: Game | undefined, data: AppSnapshot): GameLaunchOptions | undefined {
  const [options, setOptions] = useState<GameLaunchOptions>();
  useEffect(() => {
    setOptions(undefined);
    if (!game) return;
    let cancelled = false;
    window.launcher.getGameLaunchOptions(game.id)
      .then((value) => { if (!cancelled) setOptions(value); })
      .catch((error) => { if (!cancelled) setOptions({ cloudSaves: false, cloudReason: errorMessage(error), vcInstall: false, vcReason: errorMessage(error) }); });
    return () => { cancelled = true; };
  }, [game?.id, data.settings.winePath, data.settings.runtimeRoot, data.runtime.winePath, data.backend.binaryPath, data.backend.commit, data.backend.available]);
  return options;
}

/** One entry in Home's recent games: a library game, an install in progress, or both. */
export interface HomeSpot { id: string; title: string; game?: Game; task?: DownloadTask }

/** Home's recent games, most recent first. A game installing right now (not paused or waiting) counts as the most recent. */
export function homeSpots(games: readonly Game[], downloads: readonly DownloadTask[], limit = 12): HomeSpot[] {
  const task = downloads.find(item => item.status === 'running');
  const game = task ? games.find(item => item.id === task.gameId || Boolean(task.productId && item.storeId === task.productId)) : undefined;
  const installing: HomeSpot[] = task ? [{ id: game?.id ?? `install:${task.id}`, title: game?.title ?? task.title, game, task }] : [];
  return [...installing, ...games.filter(item => item !== game).map(item => ({ id: item.id, title: item.title, game: item }))].slice(0, limit);
}

/** How far an install has got, 0-100; 0 until it reports progress. */
const installDone = (task: DownloadTask) => task.progress === null ? 0 : Math.max(0, Math.min(100, task.progress));

/** A copy of the art laid over it, in black and white where the install has yet to reach, so colour fills in from the left. */
function InstallFill({ task, children }: { task: DownloadTask; children: ReactNode }) {
  return <span className="hm-bw" style={{ '--done': `${installDone(task)}%` } as CSSProperties}>{children}</span>;
}

export function HomePage({ data, go, action, openProduct, openGame }: {
  data: AppSnapshot; go: (page: Page) => void; action: (fn: () => Promise<unknown>, success?: string) => void; openProduct?: (product: CatalogProduct) => void; openGame?: (id: string) => void;
}) {
  const gamePass = useRecentGamePassShelf();
  // Jump back in: the most recent games, led by one that's installing; choosing one puts it in the spotlight.
  // Like a console, the row never scrolls: its tiles shrink to fit up to 8 games (6 on a handheld) beside All games.
  const handheld = useLayout() === 'handheld';
  const spots = homeSpots(data.games, data.downloads, handheld ? 6 : 8);
  const [pick, setPick] = useState<string>();
  const spot = spots.find((item) => item.id === pick) ?? spots[0];
  const featured = spot?.game, task = spot?.task;
  const canPlay = Boolean(!task && featured && canStartGame(featured, data));
  const launchOptions = useGameLaunchOptions(featured, data);
  const open = (game: Game) => openGame ? openGame(game.id) : go('library');
  // Selecting a tile (mouse, keyboard or controller focus) puts its art on screen; selecting it again plays it,
  // shows its install, or opens it when it can't start yet.
  const activate = (item: HomeSpot) => {
    if (item.task) go('downloads');
    else if (item.game && canStartGame(item.game, data)) action(() => window.launcher.launchGame(item.game!.id));
    else if (item.game) open(item.game);
  };
  const pressedPicked = useRef<boolean | null>(null);
  // Wide Store art first; a small package logo is never stretched across the screen. A game that's installing
  // shows its own art, black and white until the install reaches it.
  const art = task ? [featured?.heroUrl, task.heroUrl, featured?.coverUrl, task.coverUrl] : featured ? [featured.heroUrl, featured.coverUrl] : [];
  const artTitle = spot?.title ?? 'Nexus K';
  const percent = task && task.progress !== null ? Math.floor(installDone(task)) : undefined;
  const state = featured?.installState === 'ready' ? 'Ready' : featured?.installState === 'incomplete' ? 'Incomplete' : 'Imported';
  const eta = task ? etaSeconds(task) : undefined;
  const rate = task ? task.bytesPerSecond ? formatRate(task.bytesPerSecond) : task.transferRate : undefined;
  const hint = task ? task.kind === 'update' ? 'Updating now' : task.kind === 'content' ? 'Installing add-ons' : 'Installing now'
    : canPlay ? 'Select again to play' : featured?.installMessage ?? 'Finish setting up Nexus K to play it.';

  // Home's first screen is only your games: the chosen one's art fills the window behind one big row of tiles.
  return <main className="page home-page">
    <section className={`hm-stage cinematic${spot ? '' : ' welcome'}`} aria-label={spot ? `Your games: ${spot.title}` : 'Welcome'}>
      <div className="hm-stage-glow" aria-hidden="true" style={task ? { '--hm-glow-gray': 1 - installDone(task) / 100 } as CSSProperties : undefined}>
        <GameArt key={spot?.id} sources={art} title={artTitle} kind="wide" label={false} />
      </div>
      <div className="hm-stage-art" aria-hidden="true">
        <GameArt key={spot?.id} sources={art} title={artTitle} kind="wide" label={false} />
        {task ? <InstallFill key={`${spot.id}-bw`} task={task}><GameArt sources={art} title={artTitle} kind="wide" label={false} /></InstallFill> : null}
      </div>
      {spot ? <>
        <div className="hm-rail" role="group" aria-label="Recent games" style={{ '--hm-count': spots.length + 1 } as CSSProperties}>
          {spots.map((item) => <button key={item.id} className={`hm-rail-tile${item.id === spot.id ? ' selected' : ''}`} aria-pressed={item.id === spot.id}
            aria-label={item.task ? `${item.title}, installing` : item.title} title={item.title} data-gamepad-key={`home-jump:${item.id}`}
            onFocus={() => setPick(item.id)} onPointerDown={() => { pressedPicked.current = item.id === spot.id; }}
            onClick={() => { const picked = pressedPicked.current ?? true; pressedPicked.current = null; if (picked) activate(item); else setPick(item.id); }}>
            <GameArt sources={item.game ? [item.game.coverUrl, item.game.coverDataUrl] : [item.task?.coverUrl]} title={item.title} kind="poster" />
            {item.task ? <InstallFill task={item.task}><GameArt sources={item.game ? [item.game.coverUrl, item.game.coverDataUrl] : [item.task.coverUrl]} title={item.title} kind="poster" /></InstallFill> : null}
          </button>)}
          <button className="hm-rail-more" data-gamepad-key="home-jump:library" onClick={() => go('library')}><LayoutGrid /><span>All games</span></button>
        </div>
        <div className="hm-caption" key={spot.id}>
          <h1 className="hm-title">{spot.title}</h1>
          {task ? <div className="hm-meta">
            <span className="hm-state installing" role="progressbar" aria-label={`${spot.title}: install progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
              {percent === undefined ? 'Starting' : `${percent}%`}
            </span>
            {rate ? <span>{rate}</span> : null}
            {eta !== undefined ? <span>{formatDuration(eta)} left</span> : null}
            <span>{hint}</span>
          </div> : featured ? <div className="hm-meta">
            <span className={`hm-state ${featured.installState}`}>{featured.installState === 'ready' ? <Check /> : <CircleAlert />}{state}</span>
            <span>{featured.publisher ?? (featured.storeId ? 'Microsoft Store' : 'Local import')}</span>
            {launchOptions?.cloudSaves ? <span><Cloud />Cloud saves</span> : null}
            <span className="hm-hint">{hint}</span>
          </div> : null}
          {featured ? <button className="hm-details" onClick={() => open(featured)}><Info />Details</button> : null}
        </div>
      </> : <div className="hm-welcome">
        <span className="overline">Welcome to Nexus K</span>
        <h1 className="hm-title">Your PC games, brought together.</h1>
        <p className="hm-note">Import an existing Xodus installation, or install a game you own from the Store.</p>
        <div className="button-row">
          <button className="primary hm-play" onClick={() => go('library')}><ChevronRight />Import a game</button>
          <button className="secondary hm-glass" onClick={() => go('store')}><Store />Browse the Store</button>
        </div>
      </div>}
    </section>

    <HomeGamePassSection {...gamePass} open={product => openProduct ? openProduct(product) : go('store')} />

    <p className="hm-footnote"><Info />Owning or installing a game doesn't guarantee it runs with Wine, GameRuntime or anti-cheat. Unsupported features are labelled.</p>
  </main>;
}

export type StoreSort = 'relevance' | 'pass-tier' | 'title' | 'newest' | 'rating' | 'price-low' | 'price-high';
export const storeSorts: [StoreSort, string][] = [['relevance', 'Featured'], ['pass-tier', 'Game Pass tier'], ['title', 'Title A–Z'], ['newest', 'Newest'], ['rating', 'Highest rated'], ['price-low', 'Price: low to high'], ['price-high', 'Price: high to low']];
/** Store price as a number: free is 0, unknown prices sort last. */
export function storePriceValue(product: CatalogProduct): number {
  if (isFree(product)) return 0;
  const match = /(\d[\d\s.,]*)/.exec(product.purchasePrice ?? '');
  if (!match) return Number.POSITIVE_INFINITY;
  const digits = match[1].replace(/\s/g, '');
  const decimal = /[.,](\d{1,2})$/.exec(digits);
  const whole = (decimal ? digits.slice(0, decimal.index) : digits).replace(/[.,]/g, '');
  return Number(`${whole}.${decimal?.[1] ?? '0'}`);
}

/** Stable, so Microsoft Store relevance still orders games within each group. */
export function sortCatalogProducts(products: CatalogProduct[], sort: StoreSort): CatalogProduct[] {
  // A Store pass name without a known PC tier still ranks ahead of retail-only games.
  const rank = (product: CatalogProduct) => gamePassTierRank(product.includedWith ? 'gamepass' : undefined, product.gamePassTier);
  const date = (product: CatalogProduct) => Date.parse(product.releaseDate ?? '') || 0;
  const compare: Partial<Record<StoreSort, (a: CatalogProduct, b: CatalogProduct) => number>> = {
    'pass-tier': (a, b) => rank(a) - rank(b),
    title: (a, b) => a.title.localeCompare(b.title),
    newest: (a, b) => date(b) - date(a),
    rating: (a, b) => (b.averageRating ?? -1) - (a.averageRating ?? -1),
    'price-low': (a, b) => storePriceValue(a) - storePriceValue(b),
    'price-high': (a, b) => { const pa = storePriceValue(a), pb = storePriceValue(b); return (Number.isFinite(pb) ? pb : -1) - (Number.isFinite(pa) ? pa : -1); },
  };
  return compare[sort] ? [...products].sort(compare[sort]) : products;
}

export interface StoreFilters { shelf: StoreShelf; tier: 'any' | 'mine' | GamePassTier; genre: string; rating: 0 | 3 | 4 }
export const defaultStoreFilters: StoreFilters = { shelf: 'all', tier: 'any', genre: '', rating: 0 };
export function filterCatalogProducts(products: CatalogProduct[], filters: StoreFilters, myTier?: GamePassTier): CatalogProduct[] {
  const plan = filters.tier === 'mine' ? myTier : filters.tier === 'any' ? undefined : filters.tier;
  return storeShelf(products, filters.shelf)
    .filter(product => !plan || planIncludes(plan, product.gamePassTier))
    .filter(product => !filters.genre || product.categories.includes(filters.genre))
    .filter(product => !filters.rating || (product.averageRating ?? 0) >= filters.rating);
}

const passName = (product: CatalogProduct) => product.gamePassTier ? gamePassTierLabels[product.gamePassTier] : product.includedWith;

export type StoreShelf = 'all' | 'gamepass' | 'free' | 'paid' | 'ready';
const storeShelves: [StoreShelf, string][] = [['all', 'All'], ['gamepass', 'Game Pass'], ['free', 'Free'], ['paid', 'Paid'], ['ready', 'Ready to install']];
const isFree = (product: CatalogProduct) => /^(free|\$?0([.,]0+)?)$/i.test(product.purchasePrice?.trim() ?? '');
export function storeShelf(products: CatalogProduct[], shelf: StoreShelf): CatalogProduct[] {
  if (shelf === 'gamepass') return products.filter(product => passName(product));
  if (shelf === 'free') return products.filter(isFree);
  if (shelf === 'paid') return products.filter(product => !isFree(product) && Number.isFinite(storePriceValue(product)));
  if (shelf === 'ready') return products.filter(product => product.installability === 'supported');
  return products;
}

/** A dropdown styled like the filter pills beside it. */
/** "/" (when not typing) or Ctrl+F jumps to the page's search field. */
export function searchShortcut(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>, target: unknown): boolean {
  if (event.altKey) return false;
  if (event.ctrlKey || event.metaKey) return event.key.toLowerCase() === 'f';
  const element = target as { tagName?: string; isContentEditable?: boolean } | null;
  const typing = Boolean(element?.isContentEditable) || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element?.tagName ?? '');
  return event.key === '/' && !typing;
}

/** A search field shaped like the filter pills beside it. Enter submits; Esc clears; "/" or Ctrl+F focuses it. */
export function PillSearch({ label, placeholder, value, change, submit, className }: { label: string; placeholder: string; value: string; change: (value: string) => void; submit?: (value: string) => void; className?: string }) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const jump = (event: KeyboardEvent) => {
      const input = field.current;
      if (!input || event.defaultPrevented || !searchShortcut(event, event.target)) return;
      // Not behind an open dialog.
      if (document.querySelector('[role="dialog"][aria-modal="true"], .dialog-backdrop')) return;
      // Only the first visible search field on the page answers.
      if ([...document.querySelectorAll<HTMLInputElement>('.pill-search input')].find(entry => entry.offsetParent) !== input) return;
      event.preventDefault(); input.focus(); input.select();
    };
    window.addEventListener('keydown', jump);
    return () => window.removeEventListener('keydown', jump);
  }, []);
  return <label className={`pill-search${className ? ` ${className}` : ''}`}><Search />
    <input ref={field} type="search" aria-label={label} placeholder={placeholder} value={value} onChange={event => change(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter') submit?.(value.trim()); else if (event.key === 'Escape' && value) { event.preventDefault(); change(''); } }} />
    {value ? <button type="button" aria-label="Clear search" onClick={() => change('')}><X /></button> : null}
  </label>;
}

export function PillSelect<T extends string>({ label, value, options, change, groups }: { label: string; value: T; options: [T, string][]; change: (value: T) => void; groups?: { label: string; options: [T, string][] }[] }) {
  return <label className="pill-select"><span>{label}</span><select aria-label={label} value={value} onChange={event => change(event.target.value as T)}>
    {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
    {groups?.filter(group => group.options.length).map(group => <optgroup key={group.label} label={group.label}>{group.options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}</optgroup>)}
  </select></label>;
}

export function StoreFilterBar({ products, filters, change, sort, onSortChange, myTier, genres: showGenres = true }: { products: CatalogProduct[]; filters: StoreFilters; change: (filters: StoreFilters) => void; sort: StoreSort; onSortChange: (sort: StoreSort) => void; myTier?: GamePassTier; genres?: boolean }) {
  const genres = [...new Set(products.flatMap(product => product.categories))].sort((a, b) => a.localeCompare(b)).slice(0, 40);
  const update = (patch: Partial<StoreFilters>) => change({ ...filters, ...patch });
  const tiers: [StoreFilters['tier'], string][] = [['any', 'Any plan'], ...(myTier ? [['mine', `My plan (${gamePassTierLabels[myTier]})`] as [StoreFilters['tier'], string]] : []), ...gamePassTiers.map(tier => [tier, gamePassTierLabels[tier]] as [StoreFilters['tier'], string])];
  const active = filters.shelf !== 'all' || filters.tier !== 'any' || filters.genre || filters.rating;
  return <div className="store-filters" data-gamepad-filters>
    <FilterPills label="Show" value={filters.shelf} change={shelf => update({ shelf })} options={storeShelves} />
    <PillSelect label="Game Pass" value={filters.tier === 'mine' && !myTier ? 'any' : filters.tier} options={tiers} change={tier => update({ tier })} />
    {showGenres ? <PillSelect label="Genre" value={genres.includes(filters.genre) ? filters.genre : ''} options={[['', 'All genres'], ...genres.map(genre => [genre, genre] as [string, string])]} change={genre => update({ genre })} /> : null}
    <PillSelect label="Rating" value={String(filters.rating) as '0' | '3' | '4'} options={[['0', 'Any'], ['3', '3★ and up'], ['4', '4★ and up']]} change={rating => update({ rating: Number(rating) as StoreFilters['rating'] })} />
    <PillSelect label="Sort" value={sort} options={storeSorts} change={onSortChange} />
    {active ? <button type="button" className="store-filters-clear" onClick={() => change(defaultStoreFilters)}>Clear filters</button> : null}
  </div>;
}

export function StorePrice({ product }: { product: CatalogProduct }) {
  return <span className="store-price">{passName(product) ? <b className="pass-tag">{passName(product)}</b> : null}<b className={isFree(product) ? 'free' : ''}>{isFree(product) ? 'Free' : product.purchasePrice ?? 'See price'}</b></span>;
}

export function StoreProductCard({ product, selected, disabled, label, select, install }: {
  product: CatalogProduct; selected: boolean; disabled: boolean; label: string;
  select: (product: CatalogProduct) => void; install: (product: CatalogProduct) => void;
}) {
  return <article className={`catalog-card ${selected ? 'selected' : ''}`} data-gamepad-card>
    <button className="catalog-card-main" data-gamepad-auto-select="focus" data-gamepad-card-activate
      onFocus={() => select(product)} onClick={() => select(product)}>
      {product.posterUrl ? <img src={product.posterUrl} alt={`${product.title} cover`} /> : <div className="catalog-cover-placeholder"><Gamepad2 /></div>}
      {/* Every game here is a PC game, so only a game that can't (or may not) be installed is marked. */}
      {product.installability === 'supported' ? null : product.uwpPackage === 'plain'
        ? <span className="catalog-support uwp" title="An older UWP game: Experimental UWP Mode can install it"><FlaskConical />UWP</span>
        : <span className={`catalog-support ${product.installability}`} title={product.installability === 'unknown' ? undefined : 'Nexus K can\'t install this game'}>{product.installability === 'unknown' ? '?' : <><Ban /><b className="catalog-support-label">Unsupported</b></>}</span>}
      {passName(product) ? <span className="catalog-pass-ribbon">Game Pass</span> : null}
      <div><GameTitle title={product.title} /><small>{product.publisher ?? product.productId}</small><StorePrice product={product} /></div>
    </button>
    <button className="catalog-card-install" data-gamepad-skip data-gamepad-card-action disabled={disabled} onClick={() => install(product)}>
      {label === 'Preparing…' ? <LoaderCircle className="spin" /> : label === 'Installed' ? <Check /> : <Download />}{label}
    </button>
  </article>;
}

function StorePage({ data, toast, go, initialProduct, onInitialProductShown, initialQuery, sort, onSortChange, onClearSearch, onSearch }: {
  data: AppSnapshot; toast: (value: Toast) => void; go: (page: Page) => void; initialProduct?: CatalogProduct; onInitialProductShown?: () => void; initialQuery: string; sort: StoreSort; onSortChange: (sort: StoreSort) => void; onClearSearch?: () => void; onSearch?: (query: string) => void;
}) {
  const startPackageInstall = usePackageInstall();
  const mainRef = useRef<HTMLElement>(null);
  // `requested`: the page tokens this search has used, so a repeated one can't reload a page forever.
  const [catalog, setCatalog] = useState<CatalogSearchResult & { requested?: readonly string[] }>();
  // Every Store chart is a shelf on the Store home: the list, or the error that kept it from loading.
  const [shelves, setShelves] = useState<Partial<Record<StoreChart, CatalogSearchResult | string>>>({});
  const [collection, setCollection] = useState<{ request: StoreCollectionRequest; result?: CatalogSearchResult; error?: string; requested?: readonly string[] }>();
  const [filters, setFilters] = useState<StoreFilters>(defaultStoreFilters);
  const myTier = data.auth.stored === true ? currentGamePassTier(data.auth.subscription) : undefined;
  const view = (products: CatalogProduct[]) => sortCatalogProducts(filterCatalogProducts(products, filters, myTier), sort);
  const [query, setQuery] = useState(initialQuery);
  function storeHome() { setCatalog(undefined); setCollection(undefined); setSelected(undefined); setFilters(defaultStoreFilters); setQuery(''); onClearSearch?.(); }
  const [selected, setSelected] = useState<CatalogProduct>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [manualProductId, setManualProductId] = useState('');
  const [manualTitle, setManualTitle] = useState('');
  const [destination, setDestination] = useState(data.settings.installRoot);
  const [busy, setBusy] = useState<string>();
  useEffect(() => { if (!selected) setDestination(data.settings.installRoot); }, [data.settings.installRoot, selected]);
  useEffect(() => {
    if (initialQuery.trim().length < 2) return;
    let cancelled = false;
    window.launcher.searchCatalog(initialQuery).then((result) => {
      if (!cancelled) { setCatalog(result); setCollection(undefined); setSelected(undefined); }
    }).catch((error) => { if (!cancelled) toast({ kind: 'error', message: errorMessage(error) }); });
    return () => { cancelled = true; };
  }, [initialQuery]);
  useEffect(() => {
    let cancelled = false;
    for (const { id } of storeCharts) window.launcher.getCatalogCollection({ chart: id })
      .then(result => { if (!cancelled) setShelves(current => ({ ...current, [id]: result })); })
      .catch(error => { if (!cancelled) setShelves(current => ({ ...current, [id]: errorMessage(error) })); });
    return () => { cancelled = true; };
  }, []);
  const viewKey = catalog ? `search\u0000${catalog.query}` : collection ? `${collection.request.chart}\u0000${collection.request.genre ?? ''}` : 'home';
  useEffect(() => { mainRef.current?.closest('.page-scroll')?.scrollTo?.({ top: 0 }); }, [viewKey]);

  function installDestination(product: CatalogProduct): string {
    const folder = product.title.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || product.productId;
    return `${data.settings.installRoot.replace(/\/+$/, '')}/${folder}`;
  }

  function selectProduct(product: CatalogProduct) {
    setSelected(product);
    setDestination(installDestination(product));
  }
  useEffect(() => {
    if (!initialProduct) return;
    selectProduct(initialProduct);
    onInitialProductShown?.();
  }, [initialProduct]);

  async function openCollection(chart: StoreChart, genre?: StoreGenre) {
    const request: StoreCollectionRequest = genre && chartTakesGenre(chart) ? { chart, genre } : { chart };
    setCatalog(undefined); onClearSearch?.(); setFilters(defaultStoreFilters);
    setCollection({ request });
    try {
      const result = await window.launcher.getCatalogCollection(request);
      setCollection(current => current?.request === request ? { request, result } : current);
    } catch (error) {
      setCollection(current => current?.request === request ? { request, error: errorMessage(error) } : current);
    }
  }

  async function loadMore() {
    const shown = catalog;
    if (!shown?.cursor) return;
    const requested = storeRequested({ requested: shown.requested ?? [] }, shown.cursor);
    setLoadingMore(true);
    try {
      const next = await window.launcher.searchCatalog(shown.query, shown.cursor);
      const page = storePageState(shown.products, next, requested);
      setCatalog(current => current === shown ? { ...next, products: page.products, cursor: page.cursor, hasMore: page.hasMore, requested } : current);
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setLoadingMore(false); }
  }

  async function loadMoreCollection() {
    const shown = collection;
    if (!shown?.result?.cursor) return;
    const requested = storeRequested({ requested: shown.requested ?? [] }, shown.result.cursor);
    setLoadingMore(true);
    try {
      const next = await window.launcher.getCatalogCollection({ ...shown.request, page: Number(shown.result.cursor) });
      setCollection(current => {
        if (current?.request !== shown.request || !current.result) return current;
        const page = storePageState(current.result.products, next, requested);
        return { ...current, requested, result: { ...next, products: page.products, cursor: page.cursor, hasMore: page.hasMore } };
      });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setLoadingMore(false); }
  }

  const uwpMode = data.settings.experimentalUwp === true;
  // Older UWP games install from their own Store package with Experimental UWP Mode.
  const uwpInstall = (product: CatalogProduct) => product.uwpPackage === 'plain';
  const [uwpConfirm, setUwpConfirm] = useState<CatalogProduct>();
  async function installUwp(product: CatalogProduct, turnOn = false) {
    setBusy(product.productId);
    try {
      selectProduct(product);
      await window.launcher.installUwpPackage({ productId: product.installProductId ?? product.productId, title: product.title, turnOn });
      toast({ kind: 'success', message: `${product.title} was added to the Install Queue.` });
      go('downloads');
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setBusy(undefined); }
  }
  async function install(product: CatalogProduct, target = installDestination(product)) {
    if (uwpInstall(product)) {
      if (uwpMode) await installUwp(product); else setUwpConfirm(product);
      return;
    }
    setBusy(product.productId);
    try {
      if (!await startPackageInstall({ productId: product.installProductId ?? product.productId, title: product.title, destination: target })) return;
      toast({ kind: 'success', message: `Xodus is checking the license and installing ${product.title}.` });
      go('downloads');
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setBusy(undefined); }
  }

  async function manualInstall(event: FormEvent) {
    event.preventDefault(); setBusy('manual');
    try {
      if (!await startPackageInstall({ productId: manualProductId, title: manualTitle, destination })) return;
      toast({ kind: 'success', message: 'Xodus streaming started.' }); go('downloads');
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setBusy(undefined); }
  }

  async function chooseDestination() {
    let selected: string | null;
    try { selected = await window.launcher.chooseDirectory(destination); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); return; }
    if (selected) setDestination(selected);
  }

  const installedIds = new Set(data.games.flatMap((game) => game.storeId?.toUpperCase() ?? []));
  const isInstalled = (product: CatalogProduct) => installedIds.has(product.productId) || Boolean(product.installProductId && installedIds.has(product.installProductId));
  const queuedIds = new Set(data.downloads.filter(task => ['running', 'queued', 'paused'].includes(task.status)).map(task => task.productId.toUpperCase()));
  const isQueued = (product: CatalogProduct) => queuedIds.has(product.productId) || Boolean(product.installProductId && queuedIds.has(product.installProductId));
  const installDisabled = (product: CatalogProduct) => Boolean(busy) || isInstalled(product) || isQueued(product)
    || !uwpInstall(product) && (product.installability !== 'supported' || !data.backend.capabilities.streaming);
  const productCard = (product: CatalogProduct) => {
    const installed = isInstalled(product);
    return <StoreProductCard key={product.productId} product={product} selected={selected?.productId === product.productId}
      disabled={installDisabled(product)}
      label={installed ? 'Installed' : isQueued(product) ? 'In Install Queue' : busy === product.productId ? 'Preparing…' : uwpInstall(product) && !uwpMode ? 'Install…' : 'Install'}
      select={selectProduct} install={install} />;
  };
  const productGrid = (products: CatalogProduct[]) => <div className="catalog-grid" data-gamepad-grid>{products.map(productCard)}</div>;
  const noMatches = (total: number) => <div className="empty-state compact"><div><Tag /></div><h2>Nothing matches these filters</h2><p>Clear a filter to see all {total} games.</p></div>;

  const trending = shelves.TopTrending;
  const storeDown = storeCharts.every(({ id }) => typeof shelves[id] === 'string');
  const home = storeDown ? <div className="catalog-empty"><Store /><h2>The Store lists are temporarily unavailable</h2><p>{String(shelves.TopTrending)} Search still works with live Microsoft Store data.</p></div> : <>
    {typeof trending === 'object' ? <StoreHero products={trending.products} price={product => <StorePrice product={product} />} open={selectProduct} />
      : trending === undefined ? <div className="store-hero-carousel loading"><LoaderCircle className="spin" /><span>Loading the Microsoft Store…</span></div> : null}
    {storeCharts.map(({ id, label }) => {
      const shelf = shelves[id];
      const products = typeof shelf === 'object' ? (id === 'TopTrending' ? shelf.products.slice(5) : shelf.products) : [];
      if (typeof shelf === 'object' && products.length === 0) return null;
      return <StoreRail key={id} title={label} products={products} card={productCard} loading={shelf === undefined} error={typeof shelf === 'string' ? shelf : undefined} onSeeAll={() => openCollection(id)} />;
    })}
    <SectionTitle title="Browse by category" />
    <StoreGenreTiles open={genre => openCollection('TopTrending', genre)} />
  </>;

  const request = collection?.request;
  const collectionTitle = request ? request.genre ? `${genreLabel(request.genre)} · ${storeChartLabel(request.chart)}` : storeChartLabel(request.chart) : '';
  const list = collection?.result;
  const collectionView = collection ? <>
    <SectionTitle title={collectionTitle}><button type="button" className="secondary store-home" onClick={storeHome}><ArrowLeft />Store home</button></SectionTitle>
    {list ? <>
      <StoreFilterBar products={list.products} filters={filters} change={setFilters} sort={sort} onSortChange={onSortChange} myTier={myTier} genres={false} />
      {productGrid(view(list.products))}
      {list.products.length > 0 && view(list.products).length === 0 ? noMatches(list.products.length) : null}
      {list.products.length === 0 ? <div className="empty-state compact"><div><Store /></div><h2>No games in this list right now</h2><p>Try another chart or category.</p></div> : null}
      {list.hasMore ? <div className="load-more"><button className="secondary" disabled={loadingMore} onClick={loadMoreCollection}>{loadingMore ? <LoaderCircle className="spin" /> : <Plus />}Load more games</button></div> : null}
    </> : collection.error ? <div className="catalog-empty"><Store /><h2>This list is temporarily unavailable</h2><p>{collection.error}</p></div>
      : <div className="catalog-loading"><LoaderCircle className="spin" /><span>Loading {collectionTitle}…</span></div>}
  </> : null;

  const searchView = catalog ? <><SectionTitle title={`Results for “${catalog.query}”`}><button type="button" className="secondary store-home" onClick={storeHome}><ArrowLeft />Store home</button></SectionTitle><StoreFilterBar products={catalog.products} filters={filters} change={setFilters} sort={sort} onSortChange={onSortChange} myTier={myTier} />{productGrid(view(catalog.products))}{catalog.products.length > 0 && view(catalog.products).length === 0 ? noMatches(catalog.products.length) : null}{catalog.products.length === 0 ? <div className="empty-state compact"><div><Search /></div><h2>No games found</h2><p>Try a different title or a Microsoft Store Product ID.</p></div> : null}{catalog.hasMore ? <div className="load-more"><button className="secondary" disabled={loadingMore} onClick={loadMore}>{loadingMore ? <LoaderCircle className="spin" /> : <Plus />}Load more results</button></div> : null}</> : null;

  const art = selected?.heroUrl ?? selected?.posterUrl;
  const detail = selected ? <aside className="store-detail" aria-label={`${selected.title} details`}>
    <div className="store-detail-art">{art ? <img src={art} alt="" /> : <Gamepad2 />}<button type="button" className="store-detail-close" aria-label="Close details" onClick={() => setSelected(undefined)}><X /></button></div>
    <div className="store-detail-body">
      <span className="overline">{selected.categories.slice(0, 2).join(' · ') || 'Game'}</span>
      <h2>{selected.title}</h2>
      <small className="store-detail-publisher">{selected.publisher ?? 'Publisher unavailable'}{selected.averageRating ? <><span aria-hidden="true">·</span><Star />{selected.averageRating.toFixed(1)}</> : null}</small>
      <div className="store-detail-price"><StorePrice product={selected} /><span className={`store-detail-support ${uwpInstall(selected) ? 'uwp' : selected.installability}`}>{selected.installability === 'supported' ? 'PC MSIXVC verified' : selected.installability === 'unknown' ? 'Not checked' : uwpInstall(selected) ? 'UWP · Experimental' : selected.uwpPackage === 'encrypted' ? 'Encrypted UWP' : 'Unsupported'}</span></div>
      <div className="catalog-install-box"><p className={uwpInstall(selected) ? 'uwp' : selected.installability === 'supported' ? 'supported' : 'unsupported'}>{selected.supportNote}</p>{uwpInstall(selected) ? <p className="uwp-install-note"><FlaskConical />{uwpMode ? 'Install adds it to the Install Queue, downloads its package from the Microsoft Store and unpacks it with wine-pogue.' : 'Experimental UWP Mode is off. Install asks before turning it on.'} Untested; online play could get the account banned.</p> : null}{uwpInstall(selected) ? null : <label>Install location<div className="input-action"><input value={destination} onChange={(event) => setDestination(event.target.value)} /><button type="button" onClick={chooseDestination} title="Choose folder"><FolderOpen /></button></div></label>}<div className="button-row"><button className="primary" disabled={installDisabled(selected)} onClick={() => install(selected, destination)}>{busy === selected.productId ? <LoaderCircle className="spin" /> : isInstalled(selected) ? <Check /> : <ArrowDownToLine />}{isInstalled(selected) ? 'Installed' : isQueued(selected) ? 'In Install Queue' : uwpInstall(selected) ? uwpMode ? 'Install with UWP Mode' : 'Install with UWP Mode…' : 'Install with Xodus'}</button>{selected.storeUrl ? <button className="secondary" onClick={() => window.open(selected.storeUrl, '_blank')}>Store page</button> : null}</div></div>
      {selected.description ? <p className="store-detail-description">{selected.description}</p> : null}
      <small className="store-detail-ids">Store ID {selected.productId}{selected.installProductId ? ` · Package ID ${selected.installProductId}` : ''}</small>
    </div>
  </aside> : null;

  const section = catalog ? 'search' : request?.chart ?? 'home';
  return <main className="page store-page" ref={mainRef}>
    <header className="page-header"><div><h1>Store</h1></div>
      <span className="catalog-source"><StatusDot />Microsoft Store</span></header>
    <nav className="store-nav" aria-label="Store lists">
      <FilterPills label="Store lists" value={section} options={[['home', 'Home'], ...storeCharts.map(({ id, label }) => [id, label] as [string, string])]} change={value => value === 'home' ? storeHome() : openCollection(value as StoreChart, request?.genre)} />
      <PillSelect label="Category" value={request?.genre ?? ''} options={[['', 'All categories'], ...storeGenres.map(genre => [genre, genreLabel(genre)] as [string, string])]}
        change={genre => { if (genre) openCollection(request && chartTakesGenre(request.chart) ? request.chart : 'TopTrending', genre as StoreGenre); else if (request) openCollection(request.chart); }} />
      <PillSearch className="filter-search" label="Search the Store" placeholder="Search the Store" value={query} change={setQuery}
        submit={value => { if (value.length >= 2) onSearch?.(value); }} />
    </nav>
    <div className={`store-layout ${selected ? 'has-detail' : ''}`}>
      <div className="store-main">
        {catalog ? searchView : collection ? collectionView : home}
        <SectionTitle title="Install by Product ID" />
        <form className="manual-install" onSubmit={manualInstall}><label>Product ID<input value={manualProductId} onChange={(event) => setManualProductId(event.target.value)} placeholder="For example: 9N4PT8HGCDHQ" required /></label><label>Queue name <em>Optional</em><input value={manualTitle} onChange={(event) => setManualTitle(event.target.value)} /></label><label>Install location<div className="input-action"><input value={destination} onChange={(event) => setDestination(event.target.value)} required /><button type="button" onClick={chooseDestination}><FolderOpen /></button></div></label><button className="secondary" disabled={Boolean(busy) || !data.backend.capabilities.streaming}>{busy === 'manual' ? <LoaderCircle className="spin" /> : <Terminal />}Install unlisted ID</button></form>
      </div>
      {detail}
    </div>
    {uwpConfirm ? <UwpModeDialog heading={`Turn on Experimental UWP Mode to install ${uwpConfirm.title}?`} confirmLabel="Turn on and install"
      cancel={() => setUwpConfirm(undefined)} confirm={() => { const product = uwpConfirm; setUwpConfirm(undefined); void installUwp(product, true); }} /> : null}
  </main>;
}

interface GameMenuActionsProps {
  game: Game; options?: GameLaunchOptions; busy: boolean;
  onBrowse: () => void; onSettings: () => void; onInstallVc: () => void; onRemove: () => void;
  onShortcut?: (destination: 'desktop' | 'applications' | 'steam') => void;
  onUpdate?: () => void; updateDisabled?: boolean; updateLabel?: string;
  onContent?: () => void; contentDisabled?: boolean;
}

export function GameMenuActions({ game, options, busy, onBrowse, onSettings, onInstallVc, onRemove, onShortcut, onUpdate, updateDisabled, updateLabel, onContent, contentDisabled }: GameMenuActionsProps) {
  return <>
    {onUpdate ? <button role="menuitem" disabled={busy || updateDisabled} onClick={onUpdate}><RefreshCw />{updateLabel ?? 'Check for updates'}</button> : null}
    <button role="menuitem" onClick={onBrowse}><FolderOpen />Browse game files</button>
    {onContent ? <button role="menuitem" disabled={busy || contentDisabled} onClick={onContent}><PackageCheck />Manage content</button> : null}
    <button role="menuitem" onClick={onSettings}><Settings2 />Game settings</button>
    <button role="menuitem" disabled={!onShortcut || game.installState !== 'ready'} onClick={() => onShortcut?.('desktop')}><Plus />Create desktop shortcut</button>
    <button role="menuitem" disabled={!onShortcut || game.installState !== 'ready'} onClick={() => onShortcut?.('applications')}><Plus />Add to applications menu</button>
    <button role="menuitem" disabled={!onShortcut || game.installState !== 'ready'} title="Add a shortcut with available artwork, including while Steam is running." onClick={() => onShortcut?.('steam')}><Plus />Add to Steam</button>
    <button role="menuitem" disabled={busy || game.installState !== 'ready' || !options?.vcInstall} title={options?.vcReason} onClick={onInstallVc}><Download />Install / update VC++</button>
    <button role="menuitem" className="danger" disabled={busy} onClick={onRemove}><Trash2 />Remove game…</button>
  </>;
}

export function GameContextMenu({ x, y, ...actions }: GameMenuActionsProps & { x: number; y: number }) {
  const zoom = viewportZoom();
  return <div className="game-context-menu" data-game-menu role="menu" style={{ left: x / zoom, top: y / zoom }} onClick={(event) => event.stopPropagation()}><GameMenuActions {...actions} /></div>;
}

interface AccountGamesProps {
  data: AppSnapshot; toast: (value: Toast) => void; selectedId?: string;
  select?: (game: Game, openDetails?: boolean) => void; menu?: (game: Game, x: number, y: number) => void;
  filters?: LibraryFilters; onFiltersChange?: (filters: LibraryFilters) => void;
}

export function LibraryPagination({ loading, hasMore, load, searching = false }: { loading: boolean; hasMore: boolean; load: () => void; searching?: boolean }) {
  if (searching) return <div className="library-pagination"><span className="library-loading" role="status"><LoaderCircle className="spin" />Searching all library games…</span></div>;
  if (!loading && !hasMore) return null;
  return <div className="library-pagination">
    {hasMore ? <button className="secondary" disabled={loading} onClick={load}>
      {loading ? <><LoaderCircle className="spin" />Loading games…</> : 'Load more games'}
    </button> : <span className="library-loading" role="status"><LoaderCircle className="spin" />Loading account games…</span>}
  </div>;
}

export function LibraryProductCard({ product, present, downloading, installing, canInstall, install }: {
  product: AccountLibraryPage['products'][number]; present: boolean; downloading: boolean; installing?: string; canInstall: boolean; install: (product: CatalogProduct) => void;
}) {
  const disabled = present || downloading || Boolean(installing) || !canInstall;
  const label = present ? 'Installed' : downloading ? 'In Install Queue' : installing === product.productId ? 'Preparing…' : 'Install';
  const card = useRef<HTMLElement>(null);
  useBrowserLayoutEffect(() => {
    if (!disabled && document.activeElement === card.current) card.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, [disabled]);
  return <article ref={card} className="catalog-card" data-gamepad-card tabIndex={disabled ? 0 : -1} aria-label={disabled ? `${product.title}, ${label}. Action unavailable` : undefined}>
    <div className="catalog-card-main">{product.posterUrl ? <img src={product.posterUrl} alt={`${product.title} cover`} loading="lazy" /> : <div className="catalog-cover-placeholder"><Gamepad2 /></div>}<div><GameTitle title={product.title} /><small>{product.publisher ?? product.productId}</small><span>{product.access === 'owned' ? 'Owned' : product.gamePassTier ? gamePassTierLabels[product.gamePassTier] : 'Game Pass'}</span></div></div>
    <button className="catalog-card-install" disabled={disabled} onClick={() => install(product)}>{present ? <Check /> : <Download />}{label}</button>
  </article>;
}

/** Installed games first unless sorting by tier. Installed games only know their tier once their library page has loaded. */
/** Xbox-style pill row: one tap picks a filter, unlike a dropdown. */
export function FilterPills<T extends string>({ label, value, options, change }: { label: string; value: T; options: [T, string][]; change: (value: T) => void }) {
  return <div className="filter-pills" role="radiogroup" aria-label={label}>{options.map(([option, text]) =>
    <button key={option} type="button" role="radio" aria-checked={value === option} className={value === option ? 'active' : undefined} onClick={() => change(option)}>{text}</button>)}</div>;
}

/** `recentGamePass`: the official PC Game Pass "recently added" order (Store IDs, newest first). */
export function libraryRows(games: Game[], page: Pick<AccountLibraryPage, 'products' | 'accessByProductId'> | undefined, { kind, playState, sort, query }: LibraryFilters, myTier?: GamePassTier, recentGamePass?: readonly string[]) {
  const installed = new Set(games.flatMap(game => game.storeId?.toUpperCase() ?? []));
  const products = (page?.products ?? []).filter(product => !installed.has(product.productId) && !installed.has(product.installProductId ?? ''));
  const access = (game: Game) => game.storeId ? page?.accessByProductId[game.storeId.toUpperCase()] : undefined;
  const passTier = (game: Game) => {
    const id = game.storeId?.toUpperCase();
    return id ? page?.products.find(product => product.productId === id || product.installProductId === id)?.gamePassTier : undefined;
  };
  const rows = [
    ...games.filter(game => playState !== 'installable' && (kind === 'all' || access(game) === kind)).sort((a, b) => a.title.localeCompare(b.title))
      .map(game => { const tier = passTier(game); return { id: game.id, title: game.title, game, product: undefined, tier, access: access(game), rank: gamePassTierRank(access(game), tier) }; }),
    ...products.filter(() => playState !== 'installed').map(product => ({ id: product.productId, title: product.title, product, game: undefined, tier: product.gamePassTier, access: product.access, rank: gamePassTierRank(product.access, product.gamePassTier) })),
  ].filter(row => row.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  // A tier choice shows the Game Pass games that plan can play, cheapest tier first.
  const plan = sort === 'tier-mine' ? myTier : sort.startsWith('tier-') ? sort.slice(5) as GamePassTier : undefined;
  if (sort.startsWith('tier-')) {
    if (!plan) return rows;
    return rows.filter(row => planIncludes(plan, row.tier)).sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title));
  }
  if (sort === 'pass-tier') rows.sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title));
  // Game Pass games only, newest addition first; games no longer in the official list follow by title.
  if (sort === 'recent-gamepass') {
    const order = new Map((recentGamePass ?? []).map((id, index) => [id, index]));
    const position = (row: typeof rows[number]) => order.get((row.game?.storeId ?? row.product?.productId ?? '').toUpperCase())
      ?? order.get(row.product?.installProductId?.toUpperCase() ?? '') ?? Number.POSITIVE_INFINITY;
    return rows.filter(row => row.access === 'gamepass').sort((a, b) => (position(a) - position(b)) || a.title.localeCompare(b.title));
  }
  return rows;
}

export function AccountGames({ data, toast, selectedId, select, menu, filters, onFiltersChange }: AccountGamesProps) {
  const startPackageInstall = usePackageInstall();
  const [localFilters, setLocalFilters] = useState<LibraryFilters>(defaultLibraryFilters);
  const selectedFilters = filters ?? localFilters;
  const { kind, playState, sort, query } = selectedFilters;
  const updateFilters = (patch: Partial<LibraryFilters>) => (onFiltersChange ?? setLocalFilters)({ ...selectedFilters, ...patch });
  const setKind = (kind: LibraryFilters['kind']) => updateFilters({ kind });
  const setPlayState = (playState: LibraryFilters['playState']) => updateFilters({ playState });
  const setSort = (sort: LibraryFilters['sort']) => updateFilters({ sort });
  const [result, setResult] = useState<AccountLibraryPage>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [installing, setInstalling] = useState<string>();
  const [searchTerm, setSearchTerm] = useState('');
  useEffect(() => {
    if (!query.trim()) { setSearchTerm(''); return; }
    const timer = window.setTimeout(() => setSearchTerm(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  const identity = `${data.auth.stored}:${data.auth.username}:${data.auth.running}:${data.settings.market}:${data.backend.binaryPath}:${kind}`;
  const currentIdentity = useRef(identity);
  currentIdentity.current = identity;
  const [loadedIdentity, setLoadedIdentity] = useState(identity);
  const available = data.auth.stored === true && !data.auth.running && data.backend.capabilities.library;
  useEffect(() => {
    let cancelled = false;
    setResult(undefined); setLoadedIdentity(identity); setError(undefined);
    if (!available) { setBusy(false); return; }
    setBusy(true);
    window.launcher.getAccountLibrary(kind).then(value => { if (!cancelled) setResult(value); })
      .catch(error => { if (!cancelled) setError(errorMessage(error)); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [identity, available]);
  // Never display the previous account's cards while the identity effect settles.
  const visible = loadedIdentity === identity ? result : undefined;
  // Installed games are already in the snapshot. Account searches must also
  // resolve every remaining licensed page before reporting no matches.
  const searching = available && playState !== 'installed' && Boolean(query.trim()) && !error && (busy || Boolean(visible?.cursor));
  useEffect(() => {
    if (!searching || busy || !visible?.cursor || searchTerm !== query.trim()) return;
    void load();
  }, [identity, searching, busy, visible?.cursor, searchTerm, query]);
  const installed = new Set(data.games.flatMap(game => game.storeId?.toUpperCase() ?? []));
  const queued = new Set(data.downloads.filter(task => ['running', 'queued', 'paused'].includes(task.status)).map(task => task.productId.toUpperCase()));
  const access = (game: Game) => game.storeId ? visible?.accessByProductId[game.storeId.toUpperCase()] : undefined;
  const myTier = data.auth.stored === true ? currentGamePassTier(data.auth.subscription) : undefined;
  // The official "recently added" order loads once, when that order is first chosen.
  const [recentGamePass, setRecentGamePass] = useState<string[]>();
  useEffect(() => {
    if (sort !== 'recent-gamepass' || recentGamePass) return;
    let active = true;
    window.launcher.getRecentGamePassOrder().then(ids => { if (active) setRecentGamePass(ids); },
      error => { if (active) toast({ kind: 'error', message: errorMessage(error) }); });
    return () => { active = false; };
  }, [sort, recentGamePass]);
  const rows = libraryRows(data.games, visible, selectedFilters, myTier, recentGamePass);
  async function load(refresh = false) {
    setBusy(true); setError(undefined);
    try {
      const next = await window.launcher.getAccountLibrary(kind, refresh ? undefined : visible?.cursor, refresh);
      if (currentIdentity.current !== identity) return;
      if (!refresh && visible?.cursor && next.cursor === visible.cursor) throw Error('Library pagination did not advance. Refresh the library to try again.');
      // This instance is remounted on identity changes, so pending callbacks
      // cannot publish another account's products into the active component.
      setResult(old => ({ ...next, products: refresh ? next.products : [...(old?.products ?? []), ...next.products.filter(p => !old?.products.some(old => old.productId === p.productId))] }));
    } catch (error) { if (currentIdentity.current === identity) setError(errorMessage(error)); }
    finally { if (currentIdentity.current === identity) setBusy(false); }
  }
  async function install(product: CatalogProduct) {
    setInstalling(product.productId);
    try {
      const folder = product.title.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || product.productId;
      if (!await startPackageInstall({ productId: product.installProductId ?? product.productId, title: product.title,
        destination: `${data.settings.installRoot.replace(/\/+$/, '')}/${folder}` })) return;
      toast({ kind: 'success', message: `${product.title} added to Install Queue.` });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setInstalling(undefined); }
  }
  return <section className="account-games">
    <div className="library-filters" data-gamepad-filters>
      <FilterPills label="Access" value={kind} change={setKind} options={[['all', 'All games'], ['owned', 'Owned'], ['gamepass', 'In Game Pass']]} />
      <FilterPills label="Play state" value={playState} change={setPlayState} options={[['all', 'All states'], ['installed', 'Installed'], ['installable', 'Ready to install']]} />
      <PillSelect label="Sort" value={sort === 'tier-mine' && !myTier ? 'installed-first' : sort} change={setSort}
        options={[['installed-first', 'Installed first'], ['pass-tier', 'Game Pass tier'], ['recent-gamepass', 'Recently added to Game Pass']]}
        groups={[{ label: 'Games in a Game Pass plan', options: [...(myTier ? [['tier-mine', `My plan (${gamePassTierLabels[myTier]})`] as [LibraryFilters['sort'], string]] : []), ...gamePassTiers.map(tier => [`tier-${tier}`, gamePassTierLabels[tier]] as [LibraryFilters['sort'], string])] }]} />
      <PillSearch className="filter-search" label="Search library" placeholder="Search your games" value={query} change={query => updateFilters({ query })} />
      <button className="secondary library-refresh" aria-label="Refresh library" title="Refresh library" disabled={!available || busy} onClick={() => load(true)}>{busy ? <LoaderCircle className="spin" /> : <RefreshCw />}</button>
    </div>
    <div className="account-games-results">
    {!available ? <p>{data.auth.stored !== true ? 'Sign in to load your account games. Installed games remain available.' : !data.backend.capabilities.library ? 'Update the Xodus backend to load account licenses.' : 'Wait for sign-in to finish.'}</p> : null}
      {error ? <div className="alert amber"><CircleAlert /><span>{error}</span><BackendLogButton toast={toast} /></div> : null}
      <div className="catalog-grid" data-gamepad-grid>{rows.map(row => {
        if (row.game) {
          const game = row.game;
          const license = access(game);
          return <div className={`library-card-wrap catalog-card ${selectedId === game.id ? 'selected' : ''}`} data-gamepad-card key={game.id} onContextMenu={event => { event.preventDefault(); menu?.(game, event.clientX, event.clientY); }}>
            <button className="library-card catalog-card-main" data-gamepad-auto-select="focus" data-gamepad-detail-target={game.id} onFocus={() => select?.(game, false)} onClick={() => select?.(game, true)} onKeyDown={event => { if (event.key === 'F10' && event.shiftKey) { event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect(); menu?.(game, rect.left + 16, rect.top + 16); } }}><Cover game={game} /><div><GameTitle title={game.title} /><small>{game.publisher ?? 'Local installation'}</small><span>{license === 'owned' ? 'Owned' : license === 'gamepass' ? row.tier ? gamePassTierLabels[row.tier] : 'Game Pass' : 'Local installation'}</span></div></button>
            <span className="catalog-card-status" title={game.installMessage}>{game.installState === 'incomplete' ? <><CircleAlert />Incomplete</> : game.installState === 'imported' ? <><FolderOpen />Imported</> : <><Check />{data.gameUpdates?.[game.id]?.available ? 'Update available' : 'Installed'}</>}</span>
            <button className="library-card-menu-button" data-game-menu-trigger data-gamepad-skip aria-label={`Options for ${game.title}`} aria-haspopup="menu" title={`Options for ${game.title}`} onClick={event => { const rect = event.currentTarget.getBoundingClientRect(); menu?.(game, rect.right, rect.bottom); }}><MoreHorizontal /></button>
          </div>;
        }
        const product = row.product!;
        const present = installed.has(product.productId) || installed.has(product.installProductId ?? '');
        const downloading = queued.has(product.productId) || queued.has(product.installProductId ?? '');
        return <LibraryProductCard key={product.productId} product={product} present={present} downloading={downloading} installing={installing} canInstall={data.backend.capabilities.streaming} install={install} />;
      })}</div>
      {!busy && !searching && !error && !rows.length ? <p>{visible?.cursor && playState !== 'installed' ? 'No games match these filters in the loaded results. Load more to continue.' : 'No games match these filters.'}</p> : null}
      <div data-gamepad-library-footer><LibraryPagination loading={busy} hasMore={Boolean(visible?.cursor)} searching={searching} load={() => { void load(); }} />
      <p className="account-library-note">Only licensed games with a verified, supported PC package are listed. Add-ons and unsupported packages are excluded. Installation checks your license again.</p></div>
    </div>
  </section>;
}

function AccountGamesForUser(props: AccountGamesProps) {
  const { data } = props;
  return <AccountGames key={`${data.auth.username}:${data.auth.stored}:${data.auth.running}:${data.settings.market}:${data.backend.binaryPath}`} {...props} />;
}

export function ContentList({ plan, disabled, pending, install }: { plan: GameContentPlan; disabled: boolean; pending?: string; install: (id: string) => void }) {
  return <div className="content-list">{plan.items.length ? plan.items.map(item => <article key={item.productId}>
    <div><strong title={item.title}>{item.title}</strong><small>{item.access === 'owned' ? 'Owned' : item.access === 'gamepass' ? 'Game Pass' : 'License not verified'} · {item.status === 'installed' ? 'Installed' : item.status === 'available' ? 'Not installed' : item.status === 'unsupported' ? 'Unsupported package' : item.status === 'bundle' ? 'Bundle' : item.status === 'license-only' ? 'License only, nothing to download' : 'Unavailable'}</small>
      {item.downloadBytes ? <small>Download: {(item.downloadBytes / 1024 ** 2).toFixed(1)} MiB</small> : null}<small>{item.note}</small></div>
    <button className="secondary" disabled={disabled || Boolean(pending) || !item.access || !['available', 'installed'].includes(item.status)} onClick={() => install(item.productId)}><Download />{pending === item.productId ? 'Preparing…' : item.status === 'installed' ? 'Repair' : 'Install'}</button>
  </article>) : <p>No related content packages are declared by this game.</p>}</div>;
}

function GameContentDialog({ game, data, close, toast }: { game: Game; data: AppSnapshot; close: () => void; toast: (value: Toast) => void }) {
  const confirm = useConfirmation();
  const [plan, setPlan] = useState<GameContentPlan>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<string>();
  const [revision, setRevision] = useState(0);
  const queue = data.downloads.filter(task => task.kind === 'content' && task.gameId === game.id);
  const queueState = queue.map(task => task.id + ':' + task.status).join(',');
  const busy = data.downloads.some(task => ['running', 'paused', 'queued'].includes(task.status)) || Boolean(data.gameOperation && ['preparing', 'running', 'stopping'].includes(data.gameOperation.status));
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(undefined); setPlan(undefined);
    window.launcher.getGameContent(game.id).then(value => { if (!cancelled) setPlan(value); })
      .catch(error => { if (!cancelled) setError(errorMessage(error)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [game.id, data.auth.username, data.auth.stored, data.auth.running, data.backend.binaryPath, data.settings.market, revision, queueState]);
  async function install(id: string) {
    const item = plan?.items.find(item => item.productId === id);
    if (!item || !await confirm({ title: `${item.status === 'installed' ? 'Repair' : 'Install'} ${item.title}?`, message: 'This downloads licensed content into a separate managed folder. Close the game first.', confirmLabel: item.status === 'installed' ? 'Repair' : 'Install' })) return;
    setPending(id); setError(undefined);
    try { await window.launcher.installGameContent(game.id, id); toast({ kind: 'success', message: 'Content added to Install Queue.' }); }
    catch (error) { setError(errorMessage(error)); }
    finally { setPending(undefined); }
  }
  return <div className="dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !pending) close(); }}><section className="game-dialog content-dialog" role="dialog" aria-modal="true" aria-label={`Content for ${game.title}`}>
    <h2>Manage content</h2><p>{game.title}</p><p>Only verified licensed PC content can be installed. Content stays separate from the base game. Restart the game after installation. Requires a runtime with Store content support.</p>
    {loading ? <p role="status"><LoaderCircle className="spin" />Checking account licenses and packages…</p> : null}
    {error ? <p role="alert" className="error-text">{error}</p> : null}
    {plan?.runtimeSupported === false ? <p className="error-text">Update the Nexus runtime in Settings before installing related content.</p> : null}
    {plan && !loading ? <ContentList plan={plan} disabled={busy || !data.backend.capabilities.streaming || plan.runtimeSupported === false} pending={pending} install={id => { void install(id); }} /> : null}
    {queue.some(task => ['running', 'paused', 'queued'].includes(task.status)) ? <p>Content download is in Install Queue. Pause, resume or cancel it there.</p> : null}
    <div className="dialog-actions"><button className="secondary" disabled={loading || Boolean(pending)} onClick={() => setRevision(value => value + 1)}><RefreshCw />Refresh</button><button className="secondary" disabled={Boolean(pending)} data-gamepad-cancel onClick={close}>Close</button></div>
  </section></div>;
}

/** FSR 1 through gamescope, for any game: on/off, internal resolution and sharpness. */
export function FsrFields({ value, change }: { value: FsrSettings; change: (value: FsrSettings) => void }) {
  const update = (patch: Partial<FsrSettings>) => change({ ...value, ...patch });
  const listed = fsrScales.some(([scale]) => scale === value.renderScale);
  const [custom, setCustom] = useState(!listed);
  return <>
    <label className="tool-checkbox"><input type="checkbox" checked={value.enabled} onChange={event => update({ enabled: event.target.checked })} /><span>FSR upscaling (any game)</span></label>
    <small>Runs the game in gamescope at a lower resolution and upscales it to your display with AMD FSR 1 and sharpening. Works on every game, even ones without their own upscaler, and on any GPU. Needs gamescope installed.</small>
    {value.enabled ? <div className="fsr4-options">
      <label>Internal resolution<select value={custom ? 'custom' : String(value.renderScale)} onChange={event => {
        const next = event.target.value;
        setCustom(next === 'custom');
        if (next !== 'custom') update({ renderScale: Number(next) });
      }}>{fsrScales.map(([scale, label]) => <option key={scale} value={scale}>{label}</option>)}<option value="custom">Custom…</option></select></label>
      {custom ? <label>Custom resolution (%)<input type="number" min={50} max={100} step={1} value={value.renderScale}
        onChange={event => update({ renderScale: Math.min(100, Math.max(50, Math.round(Number(event.target.value) || 77))) })} /></label> : null}
      <label>Sharpness<select value={value.sharpness} onChange={event => update({ sharpness: Number(event.target.value) })}>
        {[[0, 'Sharpest'], [2, 'Sharp (default)'], [5, 'Medium'], [10, 'Soft'], [20, 'Softest']].map(([level, label]) => <option key={level} value={level}>{label}</option>)}
        {[0, 2, 5, 10, 20].includes(value.sharpness) ? null : <option value={value.sharpness}>Level {value.sharpness}</option>}
      </select></label>
      <small>Internal resolution is what the game renders before FSR upscales it, as a share of your display's resolution. The game runs fullscreen in gamescope; the Kilohertz overlay stays at your display's size. Set the game itself to fullscreen or borderless at its highest resolution.</small>
    </div> : null}
  </>;
}

export function GameLaunchToolFields({ value, change, experimentalUwp = false }: { value: GameLaunchTools; change: (value: GameLaunchTools) => void; experimentalUwp?: boolean }) {
  const update = (patch: Partial<GameLaunchTools>) => change({ ...value, ...patch });
  return <fieldset className="game-launch-tools"><legend>Launch tools</legend>
    {experimentalUwp || value.experimentalUwp ? <>
      <label className="tool-checkbox"><input type="checkbox" checked={value.experimentalUwp === true} onChange={event => update({ experimentalUwp: event.target.checked })} /><span>Use Experimental UWP Mode (wine-pogue)</span></label>
      <small>{experimentalUwp ? 'Untested. Runs this game with wine-pogue instead of Xodus, in its own prefix. Avoid online play: it could get your account banned.' : 'Experimental UWP Mode is off in Settings, so this game runs with Xodus.'}</small>
    </> : null}
    <label className="tool-checkbox"><input type="checkbox" checked={value.dualSenseCompatibility === true} onChange={event => update({ dualSenseCompatibility: event.target.checked })} /><span>DualSense compatibility mode</span></label>
    <small>Try this if a standard DualSense controller is not detected. Disables its native HIDRAW input for this game only. Advanced haptics and adaptive triggers may be unavailable. Does not change Xbox controller settings.</small>
    <label className="tool-checkbox"><input type="checkbox" checked={value.mangoHud} onChange={event => update({ mangoHud: event.target.checked })} /><span>Enable MangoHud</span></label>
    <label className="tool-checkbox"><input type="checkbox" checked={value.gamescope} onChange={event => update({ gamescope: event.target.checked })} /><span>Run in gamescope</span></label>
    {value.gamescope ? <label>Gamescope options<input value={value.gamescopeArgs} maxLength={2048} placeholder="-W 1920 -H 1080 -f" onChange={event => update({ gamescopeArgs: event.target.value })} /><small>Only options. Nexus adds the game command. MangoHud with gamescope requires mangoapp.</small></label> : null}
    <FsrFields value={value.fsr ?? defaultFsr} change={fsr => update({ fsr })} />
    <label>Launch options<textarea rows={3} value={value.launchOptions} maxLength={2048} placeholder="PROTON_ENABLE_WAYLAND=1 gamemoderun %command% --launcher-skip" onChange={event => update({ launchOptions: event.target.value })} /><small>NAME=value and wrappers before %command%, game arguments after it. Quotes are supported, not shell expansion. Variables are passed to Wine; Proton-script-only options depend on runtime support.</small></label>
    <small>Tools must already be installed. Applies to this game and its shortcuts, not the launcher.</small>
  </fieldset>;
}

export function LibraryPage({ data, toast, filters, onFiltersChange, selection }: Pick<AccountGamesProps, 'data' | 'toast' | 'filters' | 'onFiltersChange'> & { selection?: { id: string } }) {
  const confirm = useConfirmation();
  const [selectedId, setSelectedId] = useState<string | undefined>(selection?.id);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number }>();
  const [dialogGame, setDialogGame] = useState<{ id: string; kind: 'settings' | 'remove' }>();
  const [editTitle, setEditTitle] = useState('');
  const [editLocale, setEditLocale] = useState('');
  const [editTools, setEditTools] = useState<GameLaunchTools>({ ...defaultLaunchTools });
  const [localeOptions, setLocaleOptions] = useState<string[]>([]);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [diagnosticLog, setDiagnosticLog] = useState<{ log: DiagnosticLog; operationId: string }>();
  const [contentGameId, setContentGameId] = useState<string>();
  const [detailOpen, setDetailOpen] = useState(Boolean(selection));
  const pageRef = useRef<HTMLElement>(null);
  const savedScroll = useRef(0);
  const wasOpen = useRef(false);
  const selected = data.games.find((game) => game.id === selectedId) ?? data.games[0];
  function selectGame(game: Game, openDetails = false) {
    setSelectedId(game.id);
    if (openDetails) { savedScroll.current = pageRef.current?.closest('.page-scroll')?.scrollTop ?? 0; setDetailOpen(true); }
  }
  useBrowserLayoutEffect(() => {
    const scroll = pageRef.current?.closest('.page-scroll');
    if (detailOpen) {
      if (scroll) scroll.scrollTop = 0;
      pageRef.current?.querySelector<HTMLElement>('[data-gamepad-play]:not(:disabled),[data-gamepad-detail-back]')?.focus({ preventScroll: true });
    } else if (wasOpen.current) {
      if (scroll) scroll.scrollTop = savedScroll.current;
      [...pageRef.current?.querySelectorAll<HTMLElement>('[data-gamepad-detail-target]') ?? []].find(card => card.getAttribute('data-gamepad-detail-target') === selected?.id)?.focus({ preventScroll: true });
    }
    wasOpen.current = detailOpen;
  }, [detailOpen, selected?.id]);
  useEffect(() => { if (!selectedId && data.games[0]) setSelectedId(data.games[0].id); }, [data.games, selectedId]);
  useEffect(() => {
    if (!selection || !data.games.some(game => game.id === selection.id)) return;
    if (!detailOpen) savedScroll.current = pageRef.current?.closest('.page-scroll')?.scrollTop ?? 0;
    setSelectedId(selection.id);
    setMenu(undefined);
    setDetailOpen(true);
  }, [selection]);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(undefined);
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-game-menu], [data-game-menu-trigger]')) close();
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('pointerdown', outside);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('pointerdown', outside); window.removeEventListener('scroll', close, true); window.removeEventListener('keydown', escape); };
  }, [menu]);

  function openMenu(game: Game, x: number, y: number) {
    setSelectedId(game.id);
    setMenu({ id: game.id, x: Math.max(8, Math.min(x, window.innerWidth - 230)), y: Math.max(8, Math.min(y, window.innerHeight - 380)) });
  }

  function openDialog(game: Game, kind: 'settings' | 'remove') {
    setMenu(undefined);
    setEditTitle(game.title);
    setEditLocale(game.locale ?? '');
    setEditTools({ ...defaultLaunchTools, ...game.launchTools });
    setLocaleOptions([]);
    if (kind === 'settings') void window.launcher.getGameLocales(game.id).then(setLocaleOptions).catch((error) => toast({ kind: 'error', message: errorMessage(error) }));
    setDialogGame({ id: game.id, kind });
  }

  async function saveGameSettings(event: FormEvent) {
    event.preventDefault();
    if (!dialogGame) return;
    setDialogBusy(true);
    try {
      await window.launcher.updateGame(dialogGame.id, { title: editTitle.trim(), locale: editLocale, launchTools: normalizeLaunchTools(editTools) });
      toast({ kind: 'success', message: 'Game settings saved.' });
      setDialogGame(undefined);
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setDialogBusy(false); }
  }

  async function removeGame(mode: 'library' | 'delete-files') {
    if (!dialogGame) return;
    setDialogBusy(true);
    try {
      await window.launcher.removeGame(dialogGame.id, mode);
      setSelectedId(undefined);
      setDialogGame(undefined);
      toast({ kind: 'success', message: mode === 'library' ? 'Removed from library. Game files were kept.' : 'Game files permanently deleted.' });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setDialogBusy(false); }
  }

  async function importGame() {
    try {
      const game = await window.launcher.importGame();
      if (game) { setSelectedId(game.id); toast({ kind: 'success', message: `Imported ${game.title}.` }); }
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }

  async function play() {
    if (!selected) return;
    try { await window.launcher.launchGame(selected.id); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }

  async function stopGame() {
    try { await window.launcher.cancelGame(); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }

  async function installVc(game: Game) {
    try {
      await window.launcher.installGameVcRuntime(game.id);
      toast({ kind: 'success', message: 'Microsoft VC++ is ready in this game’s Proton prefix. Press Play.' });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }

  async function updateInstalledGame(game = selected) {
    if (!game || !await confirm({ title: `Update ${game.title}?`, message: 'Xodus may replace changed game files in place. Do not run the game until the update finishes.', confirmLabel: 'Update game' })) return;
    try {
      await window.launcher.updateInstalledGame(game.id);
      toast({ kind: 'success', message: `Update started for ${game.title}. See Install Queue.` });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }

  async function checkUpdates(id?: string) {
    try { await window.launcher.checkGameUpdates(id); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }
  async function openDiagnosticLog(id: string) {
    try { setDiagnosticLog({ log: await window.launcher.readDiagnosticLog(id), operationId: id }); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }

  const selectedOperation = selected && data.gameOperation?.gameId === selected.id ? data.gameOperation : undefined;
  const gameBusy = Boolean(selectedOperation && ['preparing', 'running', 'stopping'].includes(selectedOperation.status));
  const launchOptions = useGameLaunchOptions(selected, data);
  const menuGame = data.games.find((game) => game.id === menu?.id);
  const modalGame = data.games.find((game) => game.id === dialogGame?.id);
  const managementProps = (game: Game): GameMenuActionsProps => ({
    game, options: launchOptions, busy: gameBusy,
    onBrowse: () => { setMenu(undefined); void window.launcher.openPath(game.path).catch(error => toast({ kind: 'error', message: errorMessage(error) })); },
    onSettings: () => openDialog(game, 'settings'),
    onInstallVc: () => { setMenu(undefined); void installVc(game); },
    onRemove: () => openDialog(game, 'remove'),
    onShortcut: destination => {
      setMenu(undefined);
      void (destination === 'steam' ? window.launcher.addToSteam(game.id) : window.launcher.createGameShortcut(game.id, destination))
        .then(() => toast({ kind: 'success', message: destination === 'steam' ? 'Game added to Steam with available artwork.' : destination === 'desktop' ? 'Desktop shortcut created. Your desktop may ask you to allow launching it.' : 'Game added to applications menu.' }))
        .catch(error => toast({ kind: 'error', message: errorMessage(error) }));
    },
    onUpdate: () => { setMenu(undefined); if (data.gameUpdates?.[game.id]?.available) void updateInstalledGame(game); else void checkUpdates(game.id); },
    updateLabel: data.gameUpdates?.[game.id]?.checking ? 'Checking…' : data.gameUpdates?.[game.id]?.available ? 'Update game' : 'Check for updates',
    updateDisabled: Boolean(data.gameUpdates?.[game.id]?.checking || !game.storeId || game.installState !== 'ready' || !data.backend.capabilities.streaming || data.downloads.some(task => task.status === 'running')),
    onContent: () => { setMenu(undefined); setContentGameId(game.id); },
    contentDisabled: !game.storeId || data.auth.stored !== true || !data.backend.capabilities.library,
  });
  const selectedPanel = selected && detailOpen ? <GameDetails key={`${selected.id}:${data.auth.username}:${data.auth.stored}:${data.auth.running}:${data.backend.binaryPath}:${data.settings.market}`} game={selected} data={data} back={() => setDetailOpen(false)} play={<>
          <button className="primary" data-gamepad-play disabled={gameBusy || !canStartGame(selected, data)} onClick={() => play()}>{gameBusy ? <LoaderCircle className="spin" /> : <Play fill="currentColor" />}{gameBusy ? 'Working…' : 'Play'}</button>
          {gameBusy && !(selectedOperation?.kind === 'prerequisite' && selectedOperation.status === 'running') ? <button className="secondary danger" onClick={stopGame}><X />Stop</button> : null}
        </>} manage={<GameMenuActions {...managementProps(selected)} />} technical={<dl><div><dt>Store ID</dt><dd>{selected.storeId ?? 'Not found'}</dd></div><div><dt>Executable</dt><dd>{selected.executable ?? 'Not found'}</dd></div><div><dt>Location</dt><dd>{selected.path}</dd></div></dl>} notices={<>
      {selected.installMessage ? <div className="alert amber"><CircleAlert /><span>{selected.installMessage}</span></div> : null}
      <div className="game-update-status">{data.gameUpdates?.[selected.id]?.available ? <p className="success-text">Update available · {selected.installedVersion ?? 'Installed version'} → {data.gameUpdates[selected.id].latestVersion}</p> : data.gameUpdates?.[selected.id]?.available === false ? <p>Up to date · {data.gameUpdates[selected.id].latestVersion}</p> : null}{data.gameUpdates?.[selected.id]?.error ? <p className="error-text">{data.gameUpdates[selected.id].error}</p> : null}</div>
      {selectedOperation ? <details key={selectedOperation.id} className={`game-operation ${selectedOperation.status}`}><summary><strong>{selectedOperation.kind === 'prerequisite' ? selectedOperation.status === 'failed' ? 'Prerequisite failed' : selectedOperation.status === 'complete' ? 'Prerequisite ready' : 'Installing prerequisite' : selectedOperation.status === 'failed' ? 'Launch failed' : selectedOperation.status === 'complete' ? 'Game exited' : 'Launching game'}</strong><span>{selectedOperation.phase}</span></summary>{selectedOperation.log.length > 0 ? <pre>{selectedOperation.log.slice(-12).join('\n')}</pre> : null}{selectedOperation.logPath ? <button className="secondary" onClick={() => openDiagnosticLog(selectedOperation.id)}><FolderOpen />Open diagnostic log</button> : null}</details> : null}
    </>} /> : null;
  return <main ref={pageRef} className={`page library-page${detailOpen && selected ? ' library-detail-open' : ''}`}>
    <div hidden={Boolean(detailOpen && selected)}>
    <header className="page-header" data-gamepad-library-header><div><h1>My Library</h1><p>Your owned games, Game Pass games and local installations.</p></div>
      <div className="button-row"><button className="secondary" disabled={data.auth.stored !== true || gameBusy || Object.values(data.gameUpdates ?? {}).some(update => update.checking)} onClick={() => checkUpdates()}><RefreshCw />Check game updates</button><button className="secondary" onClick={importGame}><Plus />Import game</button></div></header>
    <div className="library-layout">
      <AccountGamesForUser data={data} toast={toast} filters={filters} onFiltersChange={onFiltersChange} selectedId={selected?.id} select={selectGame} menu={openMenu} />
    </div>
    </div>
    {selectedPanel}
    {menu && menuGame ? <GameContextMenu x={menu.x} y={menu.y} {...managementProps(menuGame)} /> : null}
{diagnosticLog ? <DiagnosticDialog log={diagnosticLog.log} close={() => setDiagnosticLog(undefined)} revealFile={() => window.launcher.revealDiagnosticLog(diagnosticLog.operationId)} copyLog={() => window.launcher.copyDiagnosticLog(diagnosticLog.operationId)} /> : null}
    {contentGameId && data.games.find(game => game.id === contentGameId) ? <GameContentDialog key={`${contentGameId}:${data.auth.username}:${data.auth.stored}`} game={data.games.find(game => game.id === contentGameId)!} data={data} close={() => setContentGameId(undefined)} toast={toast} /> : null}
    {dialogGame && modalGame ? <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !dialogBusy) setDialogGame(undefined); }}><section className="game-dialog" role="dialog" aria-modal="true" aria-label={dialogGame.kind === 'remove' ? `Remove ${modalGame.title}` : `Settings for ${modalGame.title}`}>
      {dialogGame.kind === 'remove' ? <GameRemovalContents game={modalGame} busy={dialogBusy} close={() => setDialogGame(undefined)} remove={mode => { void removeGame(mode); }} /> : <form onSubmit={saveGameSettings}>
        <h2>Game settings</h2>
        <label>Display name<input required value={editTitle} onChange={(event) => setEditTitle(event.target.value)} /></label>
        <label>Game language<select value={editLocale} onChange={(event) => setEditLocale(event.target.value)}><option value="">System default</option>{localeOptions.map((locale) => <option key={locale} value={locale}>{locale}</option>)}{editLocale && !localeOptions.some((locale) => locale.toLowerCase() === editLocale.toLowerCase()) ? <option value={editLocale}>{editLocale}</option> : null}</select></label>
        <p>Available languages come from the game manifest. All games use the active Xodus Runtime.</p>
        <GameLaunchToolFields value={editTools} change={setEditTools} experimentalUwp={data.settings.experimentalUwp === true} />
        <div className="dialog-actions"><button type="button" className="secondary" disabled={dialogBusy} data-gamepad-cancel onClick={() => setDialogGame(undefined)}>Cancel</button><button className="primary" disabled={dialogBusy || !editTitle.trim()}><Check />Save</button></div>
      </form>}
    </section></div> : null}
  </main>;
}

/** Play can start a finished Xodus install once the backend and Wine are ready, or a UWP game wine-pogue runs from its own files. */
export function canStartGame(game: Game, data: AppSnapshot): boolean {
  if (data.settings.experimentalUwp === true && game.launchTools?.experimentalUwp === true) return Boolean(game.executable);
  return game.installState === 'ready' && Boolean(data.backend.capabilities.run) && Boolean(data.settings.winePath || data.runtime.winePath);
}

export function DownloadsPage({ data, toast }: { data: AppSnapshot; toast: (value: Toast) => void }) {
  const startPackageInstall = usePackageInstall();
  const [retrying, setRetrying] = useState<string>();
  const [cancelId, setCancelId] = useState<string>(), [cancelOptions, setCancelOptions] = useState<DownloadCancelOptions>();
  const [checkingCancel, setCheckingCancel] = useState(false), [cancelling, setCancelling] = useState(false), [cancelError, setCancelError] = useState<string>();
  const [unfinished, setUnfinished] = useState<UnfinishedInstall[]>([]), [finishing, setFinishing] = useState<string>();
  const cancelTask = data.downloads.find(task => task.id === cancelId);
  useEffect(() => {
    if (!cancelId) return;
    let current = true; setCancelOptions(undefined); setCheckingCancel(true); setCancelError(undefined);
    void window.launcher.getDownloadCancelOptions(cancelId).then(options => { if (current) setCancelOptions(options); })
      .catch(() => { if (current) setCancelOptions({ deleteFilesAllowed: false, reason: 'Nexus K couldn\'t check this game\'s folder. You can still cancel and keep its files.' }); })
      .finally(() => { if (current) setCheckingCancel(false); });
    return () => { current = false; };
  }, [cancelId]);
  // Game folders a download never finished in: looked for again whenever the queue or the library changes.
  const queueKey = `${data.downloads.map(task => `${task.id}:${task.status}`).join()}|${data.games.map(game => `${game.id}:${game.installState}`).join()}`;
  useEffect(() => {
    let current = true;
    void window.launcher.unfinishedInstalls().then(list => { if (current) setUnfinished(list); }, () => undefined);
    return () => { current = false; };
  }, [queueKey]);
  async function cancel(mode: 'keep' | 'delete-files') {
    if (!cancelId || cancelling) return;
    setCancelling(true); setCancelError(undefined);
    try {
      await window.launcher.cancelDownload(cancelId, mode); setCancelId(undefined);
      toast({ kind: 'success', message: mode === 'delete-files' ? 'Download cancelled, and its files were deleted.' : cancelOptions?.nothingToDelete ? 'Download cancelled.' : 'Download cancelled. Its files were kept, so you can finish it later.' });
    } catch (error) { setCancelError(errorMessage(error)); }
    finally { setCancelling(false); }
  }
  async function act(work: () => Promise<unknown>) {
    try { await work(); } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }
  async function finish(item: UnfinishedInstall) {
    setFinishing(item.path);
    try {
      if (item.gameId) await window.launcher.finishGameInstall(item.gameId);
      else if (item.selectedContentId) await window.launcher.startInstall({ productId: item.productId, title: item.title, destination: item.path, selectedContentId: item.selectedContentId, selectionMarket: item.selectionMarket });
      else if (!await startPackageInstall({ productId: item.productId, title: item.title, destination: item.path })) return;
      setUnfinished(list => list.filter(entry => entry.path !== item.path));
      toast({ kind: 'success', message: `Finishing ${item.title}. It picks up from the files already downloaded.` });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setFinishing(undefined); }
  }
  async function remove(id: string) { await act(() => window.launcher.removeDownload(id)); }
  async function clearFinished() {
    try { await window.launcher.clearFinishedDownloads(); toast({ kind: 'success', message: 'Finished entries cleared. Game files were kept.' }); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }
  async function retry(task: AppSnapshot['downloads'][number]) {
    setRetrying(task.id);
    try {
      if (task.uwp) await window.launcher.installUwpPackage({ productId: task.productId, title: task.title });
      else if (task.kind === 'update' && task.gameId) await window.launcher.updateInstalledGame(task.gameId);
      else if (task.kind === 'content') {
        if (!task.gameId) throw Error('This add-on download has no game.');
        await window.launcher.installGameContent(task.gameId, task.productId);
      }
      else if (!await startPackageInstall({ productId: task.productId, title: task.title, destination: task.destination })) return;
      toast({ kind: 'success', message: `Retrying ${task.title}.` });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setRetrying(undefined); }
  }

  const order = data.downloadOrder ?? [];
  // The install running now; an older snapshot without the queue's order shows every running one.
  const current = data.downloads.filter(task => data.activeDownload !== undefined ? task.id === data.activeDownload : task.status === 'running');
  const place = (task: DownloadTask) => { const index = order.indexOf(task.id); return index < 0 ? Number.MAX_SAFE_INTEGER : index; };
  const waiting = data.downloads.filter(task => task.status === 'queued' && !current.includes(task)).sort((a, b) => place(a) - place(b));
  const paused = data.downloads.filter(task => task.status === 'paused' && !current.includes(task));
  const finished = data.downloads.filter(task => !['running', 'paused', 'queued'].includes(task.status));
  const cover = (task: DownloadTask, fallback: ReactNode) => task.coverUrl ? <img className="download-cover" src={task.coverUrl} alt={`${task.title} artwork`} /> : fallback;
  const heading = (task: DownloadTask) => <div className="download-heading"><div><h3>{task.kind === 'update' ? `Update · ${task.title}` : task.title}</h3><span>{task.uwp ? 'UWP game · ' : ''}{task.productId} · {task.destination}</span></div><strong>{queueBadge(task)}</strong></div>;
  const cancelButton = (task: DownloadTask) => <button disabled={task.cancelling} onClick={() => setCancelId(task.id)} title="Cancel download">{task.cancelling ? <LoaderCircle className="spin" /> : <X />}</button>;
  const savedBar = (task: DownloadTask) => task.progress ? <div className="progress-track"><i style={{ width: `${task.progress}%` }} /></div> : null;

  const empty = !data.downloads.length && !unfinished.length;
  return <main className="page downloads-page">
    <header className="page-header"><div><h1>Install Queue</h1></div>{finished.length ? <button className="secondary" disabled={data.downloads.some(task => task.cancelling)} onClick={clearFinished}><Trash2 />Clear finished</button> : null}</header>
    {data.downloadProgressSupported === false ? <div className="alert amber"><CircleAlert /><span>Update the Nexus backend in Settings for numeric download progress and Pause/Resume. Downloads still work with an older backend.</span></div> : null}
    {empty ? <div className="empty-state"><div><Download /></div><h2>Nothing in the queue</h2><p>Installations started from Store will appear here.</p></div> : <div className="download-list">
      {current.map(task => <DownloadHero key={task.id} task={task} settings={data.settings} actions={<div className="download-actions">
        <button disabled={task.cancelling || !task.canPause || task.controlPending} onClick={() => void act(() => task.status === 'paused' ? window.launcher.resumeDownload(task.id) : window.launcher.pauseDownload(task.id))}
          title={task.status === 'paused' ? 'Resume download' : task.canPause ? waiting.length ? 'Pause: the next download starts, and this one keeps its progress' : 'Pause download' : 'Pause is available while downloading game files'}>
          {task.controlPending ? <LoaderCircle className="spin" /> : task.status === 'paused' ? <Play /> : <Pause />}</button>
        {cancelButton(task)}
        <button onClick={() => window.launcher.openPath(task.destination)} title="Open folder"><FolderOpen /></button>
      </div>} />)}

      {waiting.length ? <SectionTitle title="Up next" /> : null}
      {waiting.map((task, index) => <article className="download-item queued" key={task.id}>
        <div className="download-status">{cover(task, <Clock3 />)}</div>
        <div className="download-main">{heading(task)}{savedBar(task)}<p>{queueLine(task, index + 1)}</p></div>
        <div className="download-actions">
          <button disabled={task.cancelling} onClick={() => void act(() => window.launcher.resumeDownload(task.id))} title={current.length ? 'Download now: the current download continues right after it' : 'Download now'}><ArrowDownToLine /></button>
          <button disabled={task.cancelling || index === 0} onClick={() => void act(() => window.launcher.moveDownload(task.id, -1))} title="Move up"><ChevronUp /></button>
          <button disabled={task.cancelling || index === waiting.length - 1} onClick={() => void act(() => window.launcher.moveDownload(task.id, 1))} title="Move down"><ChevronDown /></button>
          {cancelButton(task)}
        </div>
      </article>)}

      {paused.length ? <SectionTitle title="Paused" /> : null}
      {paused.map(task => <article className="download-item paused" key={task.id}>
        <div className="download-status">{cover(task, <Pause />)}</div>
        <div className="download-main">{heading(task)}{savedBar(task)}<p>{queueLine(task, 0)}</p></div>
        <div className="download-actions">
          <button disabled={task.cancelling || task.controlPending} onClick={() => void act(() => window.launcher.resumeDownload(task.id))} title={current.length ? 'Resume now: the current download continues right after it' : 'Resume download'}>{task.controlPending ? <LoaderCircle className="spin" /> : <Play />}</button>
          {cancelButton(task)}
          <button onClick={() => window.launcher.openPath(task.destination)} title="Open folder"><FolderOpen /></button>
        </div>
      </article>)}

      {unfinished.length ? <SectionTitle title="Found on this PC" /> : null}
      {unfinished.map(item => <article className="download-item unfinished" key={item.path}>
        <div className="download-status">{item.coverUrl ? <img className="download-cover" src={item.coverUrl} alt={`${item.title} artwork`} /> : <HardDriveDownload />}</div>
        <div className="download-main"><div className="download-heading"><div><h3>{item.title}</h3><span>{item.productId} · {item.path}</span></div><strong>Unfinished</strong></div>
          <p>Part of this game is already downloaded{item.modifiedAt ? `, last on ${new Date(item.modifiedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}. Finish installing picks up from those files.</p></div>
        <div className="download-actions">
          <button className="download-finish" disabled={Boolean(finishing)} onClick={() => void finish(item)}>{finishing === item.path ? <LoaderCircle className="spin" /> : <ArrowDownToLine />}Finish installing</button>
          <button onClick={() => window.launcher.openPath(item.path)} title="Open folder"><FolderOpen /></button>
        </div>
      </article>)}

      {finished.length ? <SectionTitle title="Finished" /> : null}
      {finished.map(task => {
        const failed = task.status === 'failed';
        return <article className={`download-item ${task.status}`} key={task.id}>
          <div className="download-status">{cover(task, failed ? <CircleAlert /> : task.status === 'complete' ? <PackageCheck /> : <X />)}{task.coverUrl && failed ? <span className="download-badge failed"><CircleAlert /></span> : null}</div>
          <div className="download-main">{heading(task)}<div className="progress-track"><i style={{ width: `${task.progress ?? 0}%` }} /></div><p className={failed ? 'error-text' : ''}>{queueLine(task, 0)}</p></div>
          <div className="download-actions">
            {failed || task.status === 'cancelled' ? <button disabled={task.cancelling || Boolean(retrying) || (task.kind === 'update' || task.kind === 'content') && data.downloads.some(entry => ['running', 'paused', 'queued'].includes(entry.status))} onClick={() => retry(task)} title="Retry installation"><RefreshCw className={retrying === task.id ? 'spin' : ''} /></button> : null}
            <button onClick={() => window.launcher.openPath(task.destination)} title="Open folder"><FolderOpen /></button>
            <button disabled={task.cancelling} onClick={() => remove(task.id)} title="Remove from queue"><Trash2 /></button>
          </div>
        </article>;
      })}
    </div>}
    {cancelTask ? <DownloadCancelDialog task={cancelTask} options={cancelOptions} loading={checkingCancel} busy={cancelling || Boolean(cancelTask.cancelling)} error={cancelError} close={() => setCancelId(undefined)} choose={mode => { void cancel(mode); }} /> : null}
  </main>;
}

/** Xbox Remote Play: Microsoft's player streams your console in its own window, signed in apart from Nexus K. */

function ToggleStatus({ ok, label }: { ok: boolean; label: string }) {
  return <span className={`dependency ${ok ? 'ok' : ''}`}>{ok ? <Check /> : <X />}{label}</span>;
}

export type SettingsSection = 'general' | 'account' | 'appearance' | 'overlay' | 'downloads' | 'runtime' | 'backend' | 'advanced' | 'debug';
const settingsSections: { id: SettingsSection; label: string; description: string; icon: ReactNode }[] = [
  { id: 'general', label: 'General', description: 'Nexus K version, updates and Steam shortcut.', icon: <Rocket /> },
  { id: 'account', label: 'Account', description: 'Your Microsoft account and where its sign-in is stored.', icon: <CircleUserRound /> },
  { id: 'appearance', label: 'Appearance', description: 'Theme, accent color, background and layout. Saved on this device.', icon: <Palette /> },
  { id: 'overlay', label: 'Kilohertz overlay', description: 'The in-game overlay and its shortcut.', icon: <Layers /> },
  { id: 'downloads', label: 'Downloads & storage', description: 'Download speed and where games are installed.', icon: <HardDrive /> },
  { id: 'runtime', label: 'Runtime', description: 'The Wine runtime your games run with.', icon: <Gamepad2 /> },
  { id: 'backend', label: 'Backend', description: 'The Xodus backend that signs in, downloads and launches games.', icon: <Terminal /> },
  { id: 'advanced', label: 'Advanced', description: 'Logging and technical details for troubleshooting.', icon: <Settings2 /> },
  { id: 'debug', label: 'Debug', description: 'Tools for testing Nexus K. Hidden again when Nexus K restarts.', icon: <Bug /> },
];
/** Settings' debug menu, opened with Up, Down, Up, Left, Right, Left; it stays until Nexus K restarts. */
let debugUnlocked = false;
function openDebugMenu() { debugUnlocked = true; showSettingsSection('debug'); }
const padNames: Record<ReturnType<typeof usePadFamily>, string> = { xbox: 'Xbox controller', dualshock: 'DualShock 4', dualsense: 'DualSense', deck: 'Steam Deck controls', keyboard: 'Keyboard' };
/** The Settings section shown next; kept while the launcher runs. */
let settingsSection: SettingsSection = 'general';
const settingsSectionEvent = 'nexus-settings-section';
/** Shows a section of Settings: call it before going to the Settings page. */
export function showSettingsSection(section: SettingsSection) {
  settingsSection = section;
  window.dispatchEvent(new CustomEvent(settingsSectionEvent, { detail: section }));
}
function SettingsPane({ id, active, children }: { id: SettingsSection; active: SettingsSection; children: ReactNode }) {
  const item = settingsSections.find(entry => entry.id === id)!;
  return <div className="settings-pane" id={`settings-pane-${id}`} aria-label={item.label} hidden={active !== id}>
    <header className="settings-pane-header"><div><h2>{item.label}</h2><p>{item.description}</p></div></header>
    {children}
  </div>;
}

export function SettingsPage({ data, toast }: { data: AppSnapshot; toast: (value: Toast) => void }) {
  const confirm = useConfirmation();
  const [form, setForm] = useState<Settings>(data.settings);
  const [busy, setBusy] = useState<string>();
  const [logs, setLogs] = useState<string[]>([]);
  const [runtimeLogs, setRuntimeLogs] = useState<string[]>([]);
  useEffect(() => setForm(data.settings), [data.settings]);
  useEffect(() => window.launcher.onOperationLog(({ scope, line }) => {
    if (scope === 'backend') setLogs((items) => [...items.slice(-199), line]);
    if (scope === 'runtime') setRuntimeLogs((items) => [...items.slice(-199), line]);
  }), []);

  async function invoke(name: string, fn: () => Promise<unknown>, success?: string) {
    setBusy(name);
    try { await fn(); if (success) toast({ kind: 'success', message: success }); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setBusy(undefined); }
  }

  async function pick(kind: 'install' | 'backend' | 'runtime' | 'wine') {
    let selected: string | null;
    try {
      selected = kind === 'wine'
        ? await window.launcher.chooseFile(form.winePath)
        : await window.launcher.chooseDirectory(kind === 'install' ? form.installRoot : kind === 'backend' ? form.externalXodusRoot : form.runtimeRoot);
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); return; }
    if (selected) setForm((current) => ({ ...current, [kind === 'install' ? 'installRoot' : kind === 'backend' ? 'externalXodusRoot' : kind === 'runtime' ? 'runtimeRoot' : 'winePath']: selected }));
  }

  const caps = data.backend.capabilities;
  const runtimeInfo = runtimeDisplay(data.runtime);
  const [section, setSection] = useState<SettingsSection>(settingsSection);
  const [debug, setDebug] = useState(debugUnlocked);
  useEffect(() => {
    const listener = (event: Event) => { const next = (event as CustomEvent<SettingsSection>).detail; if (next === 'debug') setDebug(debugUnlocked); setSection(next); };
    window.addEventListener(settingsSectionEvent, listener);
    return () => window.removeEventListener(settingsSectionEvent, listener);
  }, []);
  const choose = (next: SettingsSection) => { settingsSection = next; setSection(next); };
  const layout = useLayout(), layoutPreference = useLayoutPreference(), pad = usePadFamily();
  const restartTour = () => { if (layout !== 'handheld') saveLayout('handheld'); startTour(); };
  // A dot on a section that needs attention: ['update' | 'warn', what it is].
  const alerts: Partial<Record<SettingsSection, [string, string]>> = {
    ...(data.launcherUpdate?.restartRequired ? { general: ['update', 'Restart to finish the update'] } : data.launcherUpdate?.latestVersion ? { general: ['update', 'Update available'] } : {}),
    ...(data.auth.stored === false ? { account: ['warn', 'Not signed in'] } : {}),
    ...(!data.runtime.installed ? { runtime: ['warn', 'No runtime selected'] } : nexusRuntimeUpdateAvailable(data.runtime) ? { runtime: ['update', 'Update available'] } : {}),
    ...(!data.backend.available ? { backend: ['warn', 'Backend not installed'] } : data.backend.releaseAvailable && data.backend.updateAvailable ? { backend: ['update', 'Update available'] } : {}),
  };
  // Paths, download options and logging are edited here and saved together from the bar at the bottom.
  const formKeys = ['downloadLimitMiB', 'parallelDownloads', 'market', 'installRoot', 'externalXodusRoot', 'runtimeRoot', 'winePath', 'verboseLogs'] as const;
  const formLabels: Record<typeof formKeys[number], string> = { downloadLimitMiB: 'Download speed limit', parallelDownloads: 'Parallel streams', market: 'Store region',
    installRoot: 'Game location', externalXodusRoot: 'External Xodus source', runtimeRoot: 'Runtime directory', winePath: 'Wine binary', verboseLogs: 'Verbose game logs' };
  const formValue = (settings: Settings, key: typeof formKeys[number]) => key === 'downloadLimitMiB' ? Number(settings.downloadLimitMiB ?? 0) : settings[key] ?? '';
  const changed = formKeys.filter(key => formValue(form, key) !== formValue(data.settings, key));
  const limitUnsupported = (form.downloadLimitMiB ?? 0) > 0 && !data.backend.capabilities.streamingBandwidthLimit;
  const saveForm = () => invoke('save', () => window.launcher.updateSettings(Object.fromEntries(changed.map(key => [key, form[key]])) as Partial<Settings>), 'Settings saved.');
  const launcher = data.launcherUpdate;
  const runtimeReady = data.runtime.installed && runtimeInfo.source === 'Nexus runtime';
  const channelChoice = <T extends string>(name: string, label: string, value: T, options: readonly (readonly [T, string, string])[], disabled: boolean, change: (value: T) => void) =>
    <div className="runtime-channel" role="radiogroup" aria-label={label}>
      {options.map(([option, title, note]) => <label key={option} className={`runtime-channel-option ${value === option ? 'active' : ''}`}>
        <input type="radio" name={name} value={option} checked={value === option} disabled={disabled} onChange={() => change(option)} />
        <span><strong>{title}</strong><small>{note}</small></span>
      </label>)}
    </div>;
  const pathField = (key: 'installRoot' | 'externalXodusRoot' | 'runtimeRoot' | 'winePath', kind: 'install' | 'backend' | 'runtime' | 'wine', label: string, placeholder?: string) =>
    <div className="input-action set-path"><input aria-label={label} value={form[key]} placeholder={placeholder} onChange={event => setForm({ ...form, [key]: event.target.value })} /><button aria-label={`Browse for ${label.toLowerCase()}`} title="Browse" onClick={() => pick(kind)}><FolderOpen /></button></div>;
  return <main className="page settings-page">
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Settings sections">
        <h1 className="settings-title">Settings</h1>
        {settingsSections.filter(item => item.id !== 'debug' || debug).map(item => { const alert = alerts[item.id]; return <button key={item.id} aria-current={section === item.id ? 'page' : undefined} aria-controls={`settings-pane-${item.id}`} onClick={() => choose(item.id)}>
          {item.icon}<span>{item.label}</span>{alert ? <i className={`settings-nav-dot ${alert[0]}`} title={alert[1]} aria-label={alert[1]} /> : null}</button>; })}
      </nav>
      <div className="settings-panes">
      <SettingsPane id="general" active={section}>
        <SettingHero className="launcher-card" icon={<Rocket />} overline="Nexus K" title={launcher?.currentVersion ?? 'Development build'} detail={launcherNote(launcher)}
          status={launcher?.restartRequired ? <span className="status-label ready"><StatusDot tone="green" />RESTART</span> : launcher?.latestVersion ? <span className="status-label unknown"><StatusDot tone="amber" />UPDATE</span> : null}>
          {launcher?.phase ? <p className="set-hero-phase">{launcher.phase}</p> : null}
          {launcher?.updating ? <div className="progress-track"><i style={{ width: `${launcher.progress ?? 0}%` }} /></div> : null}
          {launcher?.error ? <div className="alert amber"><CircleAlert /><span>{launcher.error}</span></div> : null}
          <div className="button-row">
            {launcher?.latestVersion && launcher.canInstall && !launcher.restartRequired ? <button className="primary" disabled={launcher.updating || Boolean(busy)} onClick={async () => { if (await confirm({ title: 'Install launcher update?', message: 'The current version is kept so you can restore it. Games and downloads must be stopped first.', confirmLabel: 'Install update' })) void invoke('launcher-install', () => window.launcher.installLauncherUpdate()); }}><ArrowDownToLine />{launcher.updating ? 'Updating…' : 'Install launcher update'}</button> : null}
            {launcher?.releaseUrl && !launcher.canInstall ? <a className="primary" href={launcher.releaseUrl} target="_blank" rel="noreferrer"><ArrowDownToLine />Download update</a> : null}
            {launcher?.restartRequired ? <button className="primary" onClick={() => invoke('launcher-restart', () => window.launcher.restartLauncher())}><RefreshCw />Restart launcher</button> : null}
            <button className="secondary" disabled={launcher?.checking || launcher?.updating || launcher?.restartRequired} onClick={() => invoke('update-check', () => window.launcher.checkLauncherUpdate(), 'Update check finished.')}>{launcher?.checking ? <LoaderCircle className="spin" /> : <RefreshCw />}Check for updates</button>
          </div>
        </SettingHero>
        <SettingGroup title="Updates">
          <SettingRow icon={<GitBranch />} title="Update channel" detail="Which Nexus K releases you're offered." stack>
            {channelChoice('launcher-channel', 'Launcher update channel', data.settings.launcherChannel ?? 'stable', [['stable', 'Stable', 'Offers a new version once it has been out for 6 hours, so a broken release can be pulled before it reaches you.'], ['chaos', 'Chaos', 'Offers every release from GitHub the moment it\u2019s published, test builds included. Expect bugs.']] as const,
              Boolean(busy) || Boolean(launcher?.updating), channel => invoke('launcher-channel', () => window.launcher.setLauncherChannel(channel), channel === 'chaos' ? 'Chaos channel selected. Every new release will be offered.' : 'Stable channel selected.'))}
          </SettingRow>
          {launcher?.canRollback ? <SettingRow icon={<RotateCcw />} title="Previous version" detail="Go back to the version you had before the last update. Your settings and games will not change.">
            <button className="secondary" disabled={launcher.updating || Boolean(busy)} onClick={async () => { if (await confirm({ title: 'Restore previous launcher?', message: 'Your settings and games will not change.', confirmLabel: 'Restore launcher' })) void invoke('launcher-rollback', () => window.launcher.rollbackLauncherUpdate()); }}>Restore previous launcher</button>
          </SettingRow> : null}
        </SettingGroup>
        <SettingGroup title="Steam">
          <SettingRow icon={<Plus />} title="Add Nexus K to Steam" detail="Adds Nexus K to your Steam library with artwork, including while Steam is running, so you can start it from Gaming Mode.">
            <button className="secondary" disabled={Boolean(busy)} onClick={() => invoke('steam-launcher', () => window.launcher.addToSteam(), 'Nexus K added to Steam.')}>Add to Steam</button>
          </SettingRow>
        </SettingGroup>
      </SettingsPane>
      <SettingsPane id="account" active={section}>
        <SettingHero className="account-card" icon={<AccountAvatar auth={data.auth} large />} overline="Microsoft account"
          title={data.auth.gamertag ?? data.auth.username ?? (data.auth.stored === false ? 'Not signed in' : 'Account status unavailable')}
          detail={data.auth.stored === true ? 'Credentials stored by Xodus' : 'Authentication uses the original Xodus webview'}
          status={<span className={`status-label ${data.auth.stored === true ? 'ready' : data.auth.stored === false ? 'off' : 'unknown'}`}><StatusDot tone={data.auth.stored === true ? 'green' : data.auth.stored === false ? 'red' : 'amber'} />{data.auth.stored === true ? 'STORED' : data.auth.stored === false ? 'SIGNED OUT' : 'UNKNOWN'}</span>}>
          {data.auth.note ? <div className="account-note"><CircleAlert /><span>{data.auth.note}</span></div> : null}
          <div className="button-row"><button className="primary" disabled={!caps.login || data.auth.running} onClick={() => invoke('login', () => window.launcher.login(), 'Xodus sign-in completed.')}>{data.auth.running ? <LoaderCircle className="spin" /> : <LogIn />}{data.auth.stored ? 'Sign in again' : 'Sign in with Xodus'}</button><button className="secondary" disabled={!caps.logout || data.auth.running || data.auth.stored === false} title={caps.logoutDevice ? 'Signs out every account. This PC stays registered with Microsoft.' : undefined} onClick={() => invoke('logout', () => window.launcher.logout(), 'Stored Xodus user credentials were removed.')}>Sign out</button><button className="secondary" disabled={!caps.account || data.auth.running} onClick={() => invoke('account', () => window.launcher.refreshAccount())}><RefreshCw />Refresh status</button></div>
          <PasskeySignInNotice />
        </SettingHero>
        {data.settings.credentialStore === 'portable' ? null : <SettingGroup title="Security"><KeyringSetup compact disabled={data.auth.running} /></SettingGroup>}
        <AccountOptions data={data} invoke={invoke} />
      </SettingsPane>
      <SettingsPane id="appearance" active={section}>
        <AppearanceSettings settings={data.settings} />
      </SettingsPane>
      <SettingsPane id="overlay" active={section}>
        <OverlaySettings settings={data.settings} saveSettings={patch => invoke('overlay-shortcut', () => window.launcher.updateSettings(patch), 'Overlay shortcut saved.')} />
      </SettingsPane>
      <SettingsPane id="downloads" active={section}>
        <SettingGroup title="Downloads">
          <SettingRow icon={<Gauge />} title="Download speed limit" detail={limitUnsupported ? 'Update the Nexus backend to use a speed limit.' : '0 = unlimited. Applies to active and future game downloads.'}>
            <label className="set-number"><input type="number" min="0" max="1024" step="0.1" aria-label="Download speed limit in MiB/s" value={form.downloadLimitMiB ?? 0} onChange={event => setForm({ ...form, downloadLimitMiB: Number(event.target.value) })} /><span>MiB/s</span></label>
          </SettingRow>
          <SettingRow icon={<Layers />} title="Parallel streams" detail="How many connections a download uses at once. More can be faster on a quick connection.">
            <label className="set-number"><input type="number" min="1" max="16" aria-label="Parallel streams" value={form.parallelDownloads} onChange={event => setForm({ ...form, parallelDownloads: Number(event.target.value) })} /></label>
          </SettingRow>
          <SettingRow icon={<Globe />} title="Store region" detail="The Microsoft Store market for prices and catalog, like US or GB.">
            <label className="set-number wide"><input aria-label="Store region" value={form.market} onChange={event => setForm({ ...form, market: event.target.value })} /></label>
          </SettingRow>
        </SettingGroup>
        <SettingGroup title="Storage">
          <SettingRow icon={<HardDrive />} title="Default game location" detail="New installs go here. Games you already have stay where they are." stack>
            {pathField('installRoot', 'install', 'Default game location')}
          </SettingRow>
        </SettingGroup>
        <SettingGroup title="Launch paths" note="The external Xodus checkout is never modified.">
          <SettingRow icon={<GitBranch />} title="External Xodus source" detail="Use a Xodus checkout of your own instead of the managed backend." stack>
            {pathField('externalXodusRoot', 'backend', 'External Xodus source')}
          </SettingRow>
          <SettingRow icon={<Boxes />} title="Versioned runtime directory" detail="Where Nexus runtimes are kept, one folder per version." stack>
            {pathField('runtimeRoot', 'runtime', 'Versioned runtime directory')}
          </SettingRow>
          <SettingRow icon={<Wine />} title="Wine / Xodus Proton binary" detail="Leave empty to let the runtime manager choose." stack>
            {pathField('winePath', 'wine', 'Wine / Xodus Proton binary', 'Selected automatically by the runtime manager')}
          </SettingRow>
        </SettingGroup>
      </SettingsPane>
      <SettingsPane id="runtime" active={section}>
        <SettingHero icon={<Gamepad2 />} overline="Nexus runtime" title={data.runtime.installed ? runtimeInfo.title : 'No runtime selected'}
          detail={data.runtime.installed ? `Active: ${runtimeInfo.title} · ${runtimeInfo.version}` : 'Install the Nexus runtime to play games.'}
          status={<span className={`status-label ${runtimeReady ? 'ready' : 'unknown'}`}><StatusDot tone={runtimeReady ? 'green' : 'amber'} />{!data.runtime.installed ? 'MISSING' : runtimeInfo.source === 'Nexus runtime' ? 'READY' : 'OTHER RUNTIME'}</span>}>
          {data.runtime.nexusError ? <div className="alert amber"><CircleAlert /><span>{data.runtime.nexusError}</span></div> : null}
          {data.runtime.error ? <div className="alert amber"><CircleAlert /><span>{data.runtime.error}</span></div> : null}
          {data.runtime.phase ? <div className="runtime-phase"><LoaderCircle className={data.runtime.updating ? 'spin' : ''} /><span>{data.runtime.phase}</span></div> : null}
          <div className="button-row">
            {nexusRuntimeUpdateAvailable(data.runtime) ? <button className="primary" disabled={Boolean(busy) || data.runtime.updating} onClick={() => invoke('runtime-install-nexus', () => window.launcher.installNexusRuntime(), 'Nexus runtime was verified, installed, and selected.')}>{busy === 'runtime-install-nexus' || data.runtime.updating ? <LoaderCircle className="spin" /> : <ArrowDownToLine />}Install {data.runtime.channel === 'experimental' ? 'experimental' : 'Nexus'} runtime{data.runtime.nexusVersion ? ` ${data.runtime.nexusVersion.replace(/^runtime-/, '')}` : ''}</button> : null}
            <button className="secondary" disabled={Boolean(busy) || data.runtime.nexusChecking} onClick={() => invoke('runtime-check', () => window.launcher.checkNexusRuntime())}>{busy === 'runtime-check' || data.runtime.nexusChecking ? <LoaderCircle className="spin" /> : <RefreshCw />}Check for updates</button>
          </div>
          {data.runtime.updating || runtimeLogs.length > 0 ? <pre className="build-log">{runtimeLogs.join('\n') || 'Waiting for output…'}</pre> : null}
        </SettingHero>
        <SettingGroup title="Channel">
          <SettingRow icon={<GitBranch />} title="Runtime channel" detail="Stable is tested with Nexus K. Experimental has the newest Wine and DXVK." stack>
            {channelChoice('runtime-channel', 'Runtime channel', data.settings.runtimeChannel ?? 'stable', [['stable', 'Stable', 'The tested Nexus runtime release.'], ['experimental', 'Experimental', 'The newest runtime build: the latest Wine, DXVK and other tools, plus fixes that aren\u2019t in the main release yet. Untested with Nexus K; games may break. Switch back to Stable any time.']] as const,
              Boolean(busy) || data.runtime.updating, channel => invoke('runtime-channel', () => window.launcher.setRuntimeChannel(channel), channel === 'experimental' ? 'Experimental runtime channel selected. Install it below.' : 'Stable runtime channel selected.'))}
          </SettingRow>
        </SettingGroup>
        <ExperimentalUwpSettings settings={data.settings} refresh={() => undefined} />
      </SettingsPane>
      <SettingsPane id="backend" active={section}>
        <SettingHero icon={<Terminal />} overline="Xodus backend" title={data.backend.version ? `Nexus backend ${data.backend.version}` : data.backend.available ? `Backend CLI ${data.backend.capabilities.version ?? 'unknown version'}` : 'Not installed'}
          detail={data.backend.available ? 'Signs in, downloads and launches your games.' : 'Install the prebuilt Nexus backend'}
          status={<span className={`status-label ${data.backend.available ? 'ready' : 'off'}`}><StatusDot tone={data.backend.available ? 'green' : 'red'} />{data.backend.available ? 'VALIDATED' : 'OFFLINE'}</span>}>
          {data.backend.blockReason ? <div className="alert amber"><CircleAlert /><span>{data.backend.blockReason}</span></div> : null}
          {data.backend.phase ? <p className="runtime-phase">{data.backend.phase}</p> : null}
          <div className="button-row">
            {data.backend.releaseAvailable && data.backend.updateAvailable ? <button className="primary" disabled={Boolean(busy) || data.backend.updating || data.backend.checking} onClick={() => invoke('backend-update', () => window.launcher.updateBackend(), 'The Nexus backend was verified, installed and activated.')}>{busy === 'backend-update' || data.backend.updating ? <LoaderCircle className="spin" /> : <ArrowDownToLine />}{data.backend.available ? 'Update backend' : 'Install backend'}</button> : null}
            <button className="secondary" disabled={Boolean(busy) || data.backend.checking || data.backend.updating} onClick={() => invoke('backend-check', () => window.launcher.checkBackendUpdate())}>{busy === 'backend-check' || data.backend.checking ? <LoaderCircle className="spin" /> : <RefreshCw />}Check for updates</button>
          </div>
        </SettingHero>
        <SettingGroup title="Diagnostics">
          <SettingRow icon={<FileText />} title="Backend diagnostic log" detail="Local operation results and safe error codes. No passwords, tokens or account contents are recorded.">
            <BackendLogButton toast={toast} />
          </SettingRow>
        </SettingGroup>
      </SettingsPane>
      <SettingsPane id="advanced" active={section}>
        <SettingGroup title="Game logging">
          <SettingRow icon={<FileText />} title="Verbose game logs" detail="Writes full Wine, vkd3d-proton and Xodus diagnostics to the per-game log file and stops coalescing repeated lines. Slower and much larger logs; use temporarily when diagnosing a crash.">
            <Switch label="Verbose game logs" checked={form.verboseLogs} onChange={verboseLogs => setForm({ ...form, verboseLogs })} />
          </SettingRow>
        </SettingGroup>
        <SettingGroup title="Backend details">
          <SettingRow title="Location" detail={<span className="diagnostic-path mono">{data.backend.binaryPath ?? 'No backend selected'}</span>} />
          <div className="set-row stack"><div className="meta-grid"><div><span>SOURCE</span><strong>{data.backend.source === 'external' ? 'External installation · read-only' : data.backend.delivery === 'release' ? 'Nexus GitHub Release' : data.backend.source === 'managed' ? 'Local versioned build' : '—'}</strong></div><div><span>COMMIT</span><strong className="mono">{data.backend.commit?.slice(0, 12) ?? '—'}</strong></div></div></div>
          <SettingRow icon={<GitBranch />} title="Build from source" detail="Builds the pinned backend source on this PC and switches to it. Needs the build tools below.">
            <button className="secondary" disabled={Boolean(busy) || data.backend.updating || data.backend.checking} onClick={() => invoke('backend-rebuild', () => window.launcher.rebuildBackend(), 'Pinned backend source was built and activated.')}>Build backend from source</button>
          </SettingRow>
          {data.backend.updating || logs.length > 0 ? <div className="set-row stack"><pre className="build-log">{logs.join('\n') || 'Waiting for backend output…'}</pre></div> : null}
        </SettingGroup>
        <SettingGroup title="Runtime details">
          <SettingRow title="Location" detail={<span className="diagnostic-path mono">{data.runtime.winePath ?? 'No runtime selected'}</span>} />
          <div className="set-row stack"><div className="meta-grid"><div><span>SOURCE</span><strong>{runtimeInfo.source}</strong></div><div><span>BUILD</span><strong className="mono">{data.runtime.commit ?? '—'}</strong></div></div></div>
        </SettingGroup>
        <SettingGroup title="Build dependencies" note="Building Xodus also requires a C/C++ toolchain, CMake, OpenSSL 3 and D-Bus development packages.">
          <div className="set-row stack"><div className="dependency-grid"><ToggleStatus ok={data.backend.prerequisites.git} label="Git" /><ToggleStatus ok={data.backend.prerequisites.cargo} label="Cargo" /><ToggleStatus ok={data.backend.prerequisites.rustc} label="Rust 1.100" /><ToggleStatus ok={data.backend.prerequisites.protoc} label="protoc" /></div></div>
        </SettingGroup>
      </SettingsPane>
      {debug ? <SettingsPane id="debug" active={section}>
        <SettingGroup title="Handheld tour">
          <SettingRow icon={<Compass />} title="Restart tour" detail={layout === 'handheld' ? 'Walks through Handheld mode again from the first step.' : 'Switches to Handheld mode and walks through it from the first step.'}>
            <button className="secondary" onClick={restartTour}><RotateCcw />Restart tour</button>
          </SettingRow>
        </SettingGroup>
        <SettingGroup title="This device">
          <div className="set-row stack"><div className="meta-grid">
            <div><span>LAYOUT</span><strong>{layout === 'handheld' ? 'Handheld' : 'Desktop'}{layoutPreference === 'auto' ? ' (Auto)' : ''}</strong></div>
            <div><span>DEVICE</span><strong>{onSteamDeck() ? 'Steam Deck' : window.launcher.isHandheldDevice() ? 'Handheld or Gaming Mode' : 'Computer'}</strong></div>
            <div><span>LAST USED</span><strong>{padNames[pad]}</strong></div>
            <div><span>TOUR</span><strong>{data.settings.handheldTour === 'done' ? 'Seen' : data.settings.handheldTour === 'pending' ? 'Waiting for Handheld mode' : 'Not offered (updated from an earlier version)'}</strong></div>
          </div></div>
        </SettingGroup>
      </SettingsPane> : null}
      {changed.length ? <div className="set-savebar" role="region" aria-label="Unsaved changes">
        <div><strong>Unsaved changes</strong><span>{limitUnsupported ? 'This backend can\u2019t limit download speed. Set the limit to 0 or update the backend first.' : changed.map(key => formLabels[key]).join(', ')}</span></div>
        <button className="secondary" disabled={busy === 'save'} onClick={() => setForm(data.settings)}>Discard</button>
        <button className="primary" disabled={busy === 'save' || limitUnsupported} onClick={() => void saveForm()}>{busy === 'save' ? <LoaderCircle className="spin" /> : <Check />}Save changes</button>
      </div> : null}
      </div>
    </div>
  </main>;
}

function backendSetupHint(backend: AppSnapshot['backend']): string {
  if (backend.checking) return 'Checking for the Xodus backend…';
  if (backend.updating) return backend.phase ? `Installing the Xodus backend… ${backend.phase}` : 'Installing the Xodus backend…';
  if (backend.blockReason) return backend.blockReason;
  return 'Sign-in unlocks once the Xodus backend is installed.';
}

function PasskeySignInNotice() {
  return <p className="passkey-sign-in-notice">Passkey sign-in requires Google Chrome installed on this computer. Other browsers are not supported. If Microsoft sign-in gets stuck, choose Continue in browser in the sign-in window.</p>;
}

export function FirstRunWizard({ data, toast }: { data: AppSnapshot; toast: (value: Toast) => void }) {
  const [installRoot, setInstallRoot] = useState(data.settings.installRoot);
  const [saving, setSaving] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  async function browse() {
    try {
      const picked = await window.launcher.chooseDirectory(installRoot);
      if (picked) setInstallRoot(picked);
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }
  async function signIn() {
    setSigningIn(true);
    try { await window.launcher.login(); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setSigningIn(false); }
  }
  async function finish() {
    setSaving(true);
    try {
      // A new install: offer the Handheld mode tour. Updates never get here, so they never see it.
      await window.launcher.updateSettings({ installRoot, firstRunCompleted: true, handheldTour: 'pending' });
      toast({ kind: 'success', message: 'Welcome to Nexus K. Install a game from the Store to get started.' });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setSaving(false); }
  }

  return <div className="wizard-overlay">
    <div className="wizard" role="dialog" aria-modal="true" aria-label="Set up Nexus K">
      <div><span className="overline">WELCOME</span><h1>Set up Nexus K</h1></div>
      <section className="wizard-disclaimer" role="note" aria-labelledby="wizard-disclaimer-title">
        <CircleAlert aria-hidden="true" />
        <div><h2 id="wizard-disclaimer-title">Independent, unofficial project</h2>
          <p>Nexus K is a fork of Xodus Nexus, built on Xodus, but it is <strong>not an official Xodus project</strong> and is not developed or maintained by the upstream Xodus developers.</p>
          <p>Please report Nexus issues only in the <a href="https://github.com/BounciestSky152/Nexus-K/issues" target="_blank" rel="noopener noreferrer">Nexus repository</a>, not upstream. A problem in Nexus may not exist in upstream Xodus.</p>
        </div>
      </section>
      <p>Choose where games install. Everything else can be changed later in Settings.</p>
      <label className="wizard-field">Games folder
        <div className="input-action"><input data-gamepad-initial value={installRoot} onChange={(event) => setInstallRoot(event.target.value)} /><button onClick={() => void browse()} title="Browse"><FolderOpen /></button></div>
        <small>New games download and extract into this folder.</small>
      </label>
      {data.settings.credentialStore === 'portable' ? null : <KeyringSetup compact disabled={signingIn || data.auth.running} />}
      <div className="wizard-account">
        <div><strong>Microsoft account</strong><small>{data.backend.available ? (data.auth.stored === true ? `Signed in as ${data.auth.username ?? 'stored account'}` : data.auth.stored === false ? 'Not signed in yet — Store browsing works without an account' : 'Account status is still being checked') : backendSetupHint(data.backend)}</small></div>
        <button className="secondary" disabled={!data.backend.capabilities.login || signingIn || data.auth.running} onClick={() => void signIn()}>{signingIn ? <LoaderCircle className="spin" /> : <LogIn />}{data.auth.stored ? 'Sign in again' : 'Sign in'}</button>
      </div>
      <div className="wizard-actions">
        <PasskeySignInNotice />
        <span>Signing in can also be done later from Settings.</span>
        <button className="primary" disabled={saving} onClick={() => void finish()}>{saving ? <LoaderCircle className="spin" /> : <Check />}Start using Nexus K</button>
      </div>
    </div>
  </div>;
}

export default function App() {
  const [page, setPage] = useState<Page>(() => window.location.hash === '#store' ? 'store' : 'home');
  // A Store product opened from elsewhere (the Home Game Pass row), shown once the Store page mounts.
  const [storeProduct, setStoreProduct] = useState<CatalogProduct>();
  const [data, setData] = useState<AppSnapshot>(emptySnapshot);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<Toast>();
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [storeSort, setStoreSort] = useState<StoreSort>('relevance');
  // App stays mounted while pages change, unlike LibraryPage/AccountGames.
  const [libraryFilters, setLibraryFilters] = useState<LibraryFilters>(() => loadLibraryFilters());
  const [librarySelection, setLibrarySelection] = useState<{ id: string }>();
  const handheld = useLayout() === 'handheld';
  // The Handheld mode tour: once for a new install, the first time Handheld mode is on; again from Settings' debug menu.
  const [tour, setTour] = useState<'auto' | 'open' | 'closed'>('auto');
  useTourRequests(() => setTour('open'));
  const tourOpen = !loading && handheld && data.settings.firstRunCompleted === true && (tour === 'open' || (tour === 'auto' && data.settings.handheldTour === 'pending'));
  // The debug code counts when it starts on Settings. Its own presses can move focus onto a Handheld tab, which
  // switches page, so it is listened for here and brings Settings back.
  const pageNow = useRef(page);
  pageNow.current = page;
  useDebugCode(() => pageNow.current === 'settings', () => { openDebugMenu(); setPage('settings'); });
  const [switcher, setSwitcher] = useState(false);
  useAccountSwitcherRequests(() => setSwitcher(true));
  const finishTour = () => { setTour('closed'); if (data.settings.handheldTour === 'pending') void window.launcher.updateSettings({ handheldTour: 'done' }).catch(() => undefined); };

  useEffect(() => {
    void window.launcher.getSnapshot().then((value) => { setData(value); setLoading(false); }).catch((error) => { setToast({ kind: 'error', message: errorMessage(error) }); setLoading(false); });
    return window.launcher.onSnapshot(setData);
  }, []);
  useEffect(() => { if (!toast) return; const timeout = window.setTimeout(() => setToast(undefined), 5000); return () => window.clearTimeout(timeout); }, [toast]);
  useEffect(() => onRemotePlayEnded(message => setToast({ kind: 'error', message })), []);
  useEffect(() => {
    // XODUS_DEMO_TOUR=1 cycles through the pages for screenshot capture.
    if (!window.launcher.isDemoTour()) return;
    const order: Page[] = ['home', 'library', 'store', 'downloads', 'settings'];
    let index = 0;
    const timer = window.setInterval(() => { index = (index + 1) % order.length; setPage(order[index]); }, 7000);
    return () => window.clearInterval(timer);
  }, []);


  function changeLibraryFilters(filters: LibraryFilters) {
    setLibraryFilters(filters);
    if (!saveLibraryFilters(filters)) setToast({ kind: 'error', message: 'Library filters could not be saved. They may reset after restarting Nexus.' });
  }

  function openLibraryGame(id: string) {
    if (!data.games.some(game => game.id === id)) return;
    setLibrarySelection({ id });
    changeLibraryFilters({ ...defaultLibraryFilters, playState: 'installed', sort: libraryFilters.sort });
    setPage('library');
  }

  function action(fn: () => Promise<unknown>, success?: string) { void fn().then(() => success && setToast({ kind: 'success', message: success })).catch((error) => setToast({ kind: 'error', message: errorMessage(error) })); }

  if (loading) return <div className="boot"><div className="brand-mark">K</div><LoaderCircle className="spin" /><span>Loading Nexus K</span></div>;
  return <ConfirmationProvider><PackageInstallProvider><AppBackground gameRunning={Boolean(data.gameOperation && ['preparing', 'running', 'stopping'].includes(data.gameOperation.status))} /><div className={handheld ? 'app-shell handheld-shell' : 'app-shell'}>
    {!data.settings.firstRunCompleted ? <FirstRunWizard data={data} toast={(value) => setToast(value)} /> : null}
    {handheld ? null : <Sidebar data={data} page={page} go={setPage} openGame={openLibraryGame} />}

    <section className="content-shell">
      <header className="topbar">{handheld ? <HandheldBar data={data} page={page} go={setPage} /> : null}<TopStatus data={data} go={setPage} openGame={openLibraryGame} /></header>
      <div className="page-scroll">{page === 'profile' ? <ProfilePage data={data} avatar={<AccountAvatar auth={data.auth} large />} membership={data.auth.stored === true ? subscriptionBadge(data.auth.subscription) : undefined}
        openSettings={() => { showSettingsSection('account'); setPage('settings'); }} openGame={openLibraryGame} /> : null}{page === 'home' ? <HomePage data={data} go={setPage} action={action} openGame={openLibraryGame} openProduct={product => { setStoreProduct(product); setPage('store'); }} /> : null}{page === 'store' ? <StorePage data={data} toast={setToast} go={setPage} initialProduct={storeProduct} onInitialProductShown={() => setStoreProduct(undefined)} initialQuery={submittedSearch} sort={storeSort} onSortChange={setStoreSort} onClearSearch={() => setSubmittedSearch('')} onSearch={setSubmittedSearch} /> : null}{page === 'library' ? <LibraryPage data={data} toast={setToast} filters={libraryFilters} onFiltersChange={changeLibraryFilters} selection={librarySelection} /> : null}{page === 'remote-play' ? <RemotePlayPage toast={setToast} /> : null}{page === 'downloads' ? <DownloadsPage data={data} toast={setToast} /> : null}{page === 'settings' ? <SettingsPage data={data} toast={setToast} /> : null}</div>
      {handheld ? <HandheldGuide page={page} /> : null}
    </section>
    {toast ? <div className={`toast ${toast.kind}`}>{toast.kind === 'success' ? <Check /> : toast.kind === 'error' ? <CircleAlert /> : <Terminal />}<span>{toast.message}</span><button onClick={() => setToast(undefined)}><X /></button></div> : null}
    {tourOpen ? <HandheldTour go={setPage} onDone={finishTour} /> : null}
    {switcher ? <AccountSwitcher data={data} onClose={() => setSwitcher(false)} toast={setToast} /> : null}
  </div><TouchKeyboard /><GamepadNavigation back={() => setPage('home')} release={releaseRemotePlay} page={delta => setPage(current => {
    const pages: Page[] = ['home', 'library', 'store', 'remote-play'];
    const index = pages.indexOf(current);
    return index === -1 ? pages[delta > 0 ? 0 : pages.length - 1] : pages[(index + delta + pages.length) % pages.length];
  })} /></PackageInstallProvider></ConfirmationProvider>;
}
