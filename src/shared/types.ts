export * from './xbox-social.js';
import type { XboxConversation, XboxFriend, XboxMessage, XboxMessageReceipt, XboxPeoplePage, XboxPlayerDetails, XboxPlayerProfile, XboxProfileGame, XboxRelationship, XboxRelationshipAction, XboxVoiceApi, XboxVoiceControlApi, XboxVoiceHostApi } from './xbox-social.js';
import type { StoreCollectionRequest } from './store-collections.js';
import type { FsrSettings } from './fsr.js';
export type Page = 'home' | 'store' | 'library' | 'remote-play' | 'downloads' | 'settings' | 'profile';

export interface BackendCapabilities {
  commands: string[];
  account: boolean;
  profile?: boolean;
  gameActivity?: boolean;
  achievements?: boolean;
  library?: boolean;
  login: boolean;
  externalAuth?: boolean;
  logout: boolean;
  download: boolean;
  streaming: boolean;
  streamingProgressJson?: boolean;
  streamingControls?: boolean;
  streamingBandwidthLimit?: boolean;
  /** `logout --accounts`: from backend 0.2.24, where plain `logout` signs out only the Store account. */
  logoutAccounts?: boolean;
  /** `logout --device`: sign out every account and forget this device's registration. */
  logoutDevice?: boolean;
  /** `login --player` / `logout --player`: a separate Xbox player next to the Store account. */
  playerAccount?: boolean;
  /** `saved-accounts`: keep several Microsoft accounts signed in and switch between them. */
  savedAccounts?: boolean;
  /** `offline-pc`: make this PC the account's offline PC, and `run --license-cache`/`--offline` to start games on saved offline licences. */
  offlinePc?: boolean;
  /** `--credential-store portable`: keep the sign-in in a private folder instead of the system keyring. */
  portableCredentials?: boolean;
  /** `login --locale`: the language of Microsoft's sign-in pages. */
  loginLocale?: boolean;
  packageSelection?: boolean;
  nativeSocial?: boolean;
  run: boolean;
  version?: string;
}

export interface AuthStatus {
  running: boolean;
  stored: boolean | null;
  username?: string;
  /** Separate Xbox player account, when one is signed in next to the Store account. */
  player?: string;
  gamertag?: string;
  avatarDataUrl?: string;
  subscription?: GamePassSubscription;
  lastResult?: 'success' | 'failed';
  lastAction?: 'login' | 'logout';
  note: string;
}

export interface GamePassSubscription {
  status: 'active' | 'none' | 'unknown';
  productIds: string[];
  checkedAt: string;
}

/** Lowest Game Pass plan whose Store license covers a game's PC package. */
export type GamePassTier = 'essential' | 'premium' | 'pc' | 'ultimate';

export interface BackendStatus {
  available: boolean;
  source: 'external' | 'managed' | 'none';
  binaryPath?: string;
  commit?: string;
  upstreamCommit?: string;
  updateAvailable: boolean;
  checking: boolean;
  updating: boolean;
  externalRoot: string;
  capabilities: BackendCapabilities;
  prerequisites: { git: boolean; cargo: boolean; rustc: boolean; protoc: boolean };
  blockReason?: string;
  linuxRunPatch?: string;
  version?: string;
  delivery?: 'release' | 'local';
  releaseAvailable?: boolean;
  releaseVersion?: string;
  phase?: string;
}

export type RuntimeChannel = 'stable' | 'experimental';
/** Launcher updates: Stable waits until a release has been out for 6 hours; Chaos takes every release at once. */
export type LauncherChannel = 'stable' | 'chaos';

export interface RuntimeStatus {
  installed: boolean;
  checking: boolean;
  updating: boolean;
  runtimeRoot: string;
  name?: string;
  winePath?: string;
  commit?: string;
  upstreamCommit?: string;
  artifactName?: string;
  artifactExpiresAt?: string;
  artifactAvailable: boolean;
  // Prebuilt runtime with the Nexus xgameruntime patches, published on the
  // Xodus Nexus GitHub releases. Preferred over the official snapshot.
  nexusAvailable?: boolean;
  nexusName?: string;
  nexusVersion?: string;
  nexusChecking?: boolean;
  nexusError?: string;
  /** Stable Nexus releases, or upstream's experimental runtime (newest dependencies and unreleased fixes). */
  channel?: RuntimeChannel;
  prerequisites: { gh: boolean; authenticated: boolean; tar: boolean; sha512sum: boolean };
  phase?: string;
  error?: string;
}

export interface GameLaunchTools {
  dualSenseCompatibility?: boolean;
  /** Run this game with wine-pogue (Settings → Experimental UWP Mode). */
  experimentalUwp?: boolean;
  mangoHud: boolean;
  gamescope: boolean;
  gamescopeArgs: string;
  launchOptions: string;
  /** FSR 1 upscaling through gamescope, for any game. */
  fsr?: FsrSettings;
}

export interface Game {
  id: string;
  title: string;
  path: string;
  storeId?: string;
  publisher?: string;
  installedVersion?: string;
  packageName?: string;
  executable?: string;
  winePath?: string; // Legacy saved field; ignored for launch. The runtime is global.
  launchArgs?: string;
  launchTools?: GameLaunchTools;
  locale?: string;
  coverDataUrl?: string;
  coverUrl?: string; // Store box art, preferred over the installation's small logo.
  heroUrl?: string; // Wide Store artwork for the game detail panel.
  installState: 'ready' | 'incomplete' | 'imported';
  installMessage?: string;
  vcRedistEncrypted?: boolean;
  antiCheat?: {
    provider: 'Easy Anti-Cheat';
    executable?: string;
    encryptedTarget: boolean;
  };
  addedAt: string;
  /** Completion of a genuine new installation. Older profiles and imports have
   * no value, so presentation must not treat `addedAt` as proof of installation. */
  installedAt?: string;
}

export interface GameLaunchOptions {
  cloudSaves: boolean;
  cloudReason?: string;
  vcInstall: boolean;
  vcReason?: string;
}

export type DownloadStage = 'initializing' | 'metadata' | 'downloading' | 'finalizing' | 'complete' | 'failed';
/** Samples kept in DownloadTask.speedHistory: one every 2 seconds for 3 minutes. */
export const DOWNLOAD_SPEED_SAMPLES = 90;
export interface DownloadTask {
  id: string;
  kind?: 'install' | 'update' | 'content';
  gameId?: string;
  title: string;
  productId: string;
  selectedContentId?: string;
  selectionMarket?: string;
  destination: string;
  status: 'queued' | 'running' | 'paused' | 'complete' | 'failed' | 'cancelled';
  canPause?: boolean;
  controlPending?: boolean;
  cancelling?: boolean;
  progress: number | null;
  downloadedBytes?: number;
  totalBytes?: number;
  transferRate?: string;
  coverUrl?: string; // Store box art for the queued product, for the queue list.
  /** Store wide art, for Home's spotlight while the game installs. */
  heroUrl?: string;
  /** The backend's stage: preparing, reading the package, downloading and extracting, finalizing. */
  stage?: DownloadStage;
  bytesPerSecond?: number;
  /** Download speed every 2 seconds for the last 3 minutes (DOWNLOAD_SPEED_SAMPLES), in bytes per second. */
  speedHistory?: number[];
  peakBytesPerSecond?: number;
  /** Bytes downloaded per second of active (unpaused) downloading in this run. */
  averageBytesPerSecond?: number;
  /** Free space on the install drive, checked while downloading. */
  diskFreeBytes?: number;
  /** Parallel download streams this download started with. */
  streams?: number;
  phase: string;
  log: string[];
  startedAt: string;
  finishedAt?: string;
  exitCode?: number;
  error?: string;
  /** Picks up a download whose files were already partly on disk. */
  finishing?: boolean;
  /** Installed from the Store's own UWP package with Experimental UWP Mode, unpacked by wine-pogue. */
  uwp?: UwpPackageRef;
}

/** The Store package a UWP install downloads, as Microsoft's delivery service lists it. */
export interface UwpPackageRef { updateId: string; revision: string; identifier: string; fileName: string; identityName: string }

/** nothingToDelete: no files have been downloaded yet, so cancelling only takes it out of the queue. */
export interface DownloadCancelOptions { deleteFilesAllowed: boolean; reason?: string; nothingToDelete?: boolean }

/** A game folder with a download that never finished, found on this PC. */
export interface UnfinishedInstall {
  path: string;
  title: string;
  productId: string;
  /** The library game it belongs to, when it's in the library. */
  gameId?: string;
  /** The queue entry that left it, when there is one. */
  downloadId?: string;
  /** The package and Store region it was downloading, when known. */
  selectedContentId?: string;
  selectionMarket?: string;
  coverUrl?: string;
  /** When its files last changed. */
  modifiedAt?: string;
}

export interface GameOperation {
  id: string;
  gameId: string;
  title: string;
  kind?: 'launch' | 'prerequisite';
  status: 'preparing' | 'running' | 'stopping' | 'complete' | 'failed';
  phase: string;
  log: string[];
  logPath?: string;
  startedAt: string;
  finishedAt?: string;
  error?: string;
}

export interface ExperimentalUwpStatus { installed: boolean; installing: boolean; version?: string; phase?: string; error?: string }

/** Frosted glass: the window is see-through, and 'blurred' when the desktop also blurs what is behind it. */
export type WindowGlass = 'off' | 'clear' | 'blurred' | 'unsupported';

export interface Settings {
  /** Where the backend keeps the Microsoft sign-in; unset means the system keyring. */
  credentialStore?: 'keyring' | 'portable';
  /** Language of Microsoft's sign-in pages; unset follows the system language. */
  signInLocale?: string;
  /** Experimental UWP Mode: lets games opt in to wine-pogue. */
  experimentalUwp?: boolean;
  /** Frosted glass: create the launcher window see-through at the next start. */
  windowGlass?: boolean;
  runtimeChannel?: RuntimeChannel;
  launcherChannel?: LauncherChannel;
  installRoot: string;
  market: string;
  parallelDownloads: number;
  downloadLimitMiB?: number;
  winePath: string;
  externalXodusRoot: string;
  runtimeRoot: string;
  verboseLogs: boolean;
  /** Pop up when a friend comes online. On unless turned off. */
  friendOnlineAlerts?: boolean;
  /** Settings > Appearance > Interface size, in percent on top of the automatic scaling; unset is 100. */
  interfaceScale?: number;
  /** Party microphone and speaker by name; unset means the system default. */
  partyInputDevice?: string;
  partyOutputDevice?: string;
  firstRunCompleted?: boolean;
  /** The Handheld mode tour: set to pending when a new install finishes its first run, done once seen. Updates never set it. */
  handheldTour?: 'pending' | 'done';
  /** Start games on their saved offline licences without contacting Microsoft. */
  offlineMode?: boolean;
  /** Global shortcut for the in-game overlay; empty turns it off. */
  overlayShortcut?: string;
  /** Keep the overlay shortcut while Nexus K is open, for games it didn't start; off unless turned on. */
  overlayAlways?: boolean;
}

export interface LauncherUpdate {
  currentVersion: string;
  latestVersion?: string;
  releaseUrl?: string;
  checking: boolean;
  checkedAt?: string;
  updating?: boolean;
  progress?: number;
  phase?: string;
  error?: string;
  canInstall?: boolean;
  restartRequired?: boolean;
  canRollback?: boolean;
  channel?: LauncherChannel;
  /** A newer release that Stable is still holding back, and when Stable offers it. */
  heldVersion?: string;
  heldUntil?: string;
}

export interface GameUpdate {
  checking: boolean;
  available?: boolean;
  latestVersion?: string;
  checkedAt?: string;
  error?: string;
}

export interface DiagnosticLog { name: string; content: string; truncated: boolean }

export interface KeyringStatus {
  state: 'ready' | 'locked' | 'stopped' | 'disabled' | 'missing' | 'needs-setup' | 'unavailable';
  gameMode: boolean;
  canStart: boolean;
  message: string;
}

export interface AppSnapshot {
  backend: BackendStatus;
  runtime: RuntimeStatus;
  games: Game[];
  downloads: DownloadTask[];
  settings: Settings;
  auth: AuthStatus;
  launcherUpdate?: LauncherUpdate;
  gameOperation?: GameOperation;
  gameUpdates?: Record<string, GameUpdate>;
  downloadProgressSupported?: boolean;
  /** The install running now, if any. */
  activeDownload?: string;
  /** The installs waiting to run, in the order they'll start. */
  downloadOrder?: string[];
}

export interface InstallRequest {
  productId: string;
  title: string;
  destination: string;
  selectedContentId?: string;
  selectionMarket?: string;
}

export interface InstallChoice {
  productId: string;
  contentId: string;
  title: string;
  platform: string;
  packageFormat: string;
  kind: string;
  supported: boolean;
}

export interface InstallPlan {
  schema: 1;
  rootProductId: string;
  market: string;
  status: 'ready' | 'choice' | 'unavailable';
  choices: InstallChoice[];
}

export interface GameContentItem {
  productId: string;
  title: string;
  access?: 'owned' | 'gamepass';
  /** bundle: contains other add-ons, listed separately; license-only: nothing to download, the game checks the license. */
  status: 'installed' | 'available' | 'unlicensed' | 'unsupported' | 'bundle' | 'license-only';
  downloadBytes?: number;
  note: string;
}

export interface GameContentPlan {
  gameId: string;
  checkedAt: string;
  runtimeSupported?: boolean;
  items: GameContentItem[];
}

export interface CatalogProduct {
  productId: string;
  installProductId?: string;
  title: string;
  description: string;
  publisher?: string;
  posterUrl?: string;
  heroUrl?: string;
  storeUrl?: string;
  categories: string[];
  purchasePrice?: string;
  includedWith?: string;
  gamePassTier?: GamePassTier;
  releaseDate?: string;
  averageRating?: number;
  installability: 'supported' | 'unsupported' | 'unknown';
  packageFormat?: string;
  supportNote: string;
  /** The PC package is a UWP app: plain ones install with Experimental UWP Mode; encrypted ones only run on Windows. */
  uwpPackage?: 'plain' | 'encrypted';
}

/** Public catalog data only, never an ownership/installation decision. */
export interface GameStoreDetails {
  productId: string;
  title: string;
  description: string;
  publisher?: string;
  heroUrl?: string;
  categories: string[];
  screenshots: string[];
  releaseDate?: string;
}

export interface GameActivity {
  status: 'available' | 'unavailable' | 'unsupported' | 'signed-out' | 'error';
  minutesPlayed?: number;
  lastPlayed?: string;
  partial?: boolean;
}

export interface GameAchievement {
  id: string;
  name: string;
  description: string;
  state: 'unlocked' | 'in-progress' | 'locked';
  secret: boolean;
  revoked: boolean;
  gamerscore?: number;
  iconUrl?: string;
  unlockedAt?: string;
  progress?: number;
}

/** An Xbox-style pop-up: an achievement, the session's achievement summary, an invite, or friends coming online. */
export interface NexusToast {
  id: string;
  kind: 'achievement' | 'summary' | 'invite' | 'game-invite' | 'friend-online';
  title: string;
  detail?: string;
  gamerscore?: number;
  iconUrl?: string;
  inviteId?: string;
}

export interface GameAchievements {
  status: 'available' | 'unavailable' | 'unsupported' | 'signed-out' | 'error';
  items?: GameAchievement[];
  partial?: boolean;
}

/** Public presence in the official PC Game Pass recent collection.
 * This is not an owned Library page and grants no account access. */
export interface RecentGamePassShelf {
  market: string;
  products: CatalogProduct[];
  fetchedAt: string;
  source: 'Microsoft Game Pass catalog';
  stale?: boolean;
}

export interface CatalogSearchResult {
  query: string;
  market: string;
  products: CatalogProduct[];
  cursor?: string;
  hasMore: boolean;
  fetchedAt: string;
  source: 'Microsoft Store';
}

export interface AccountLibraryPage {
  kind: 'all' | 'owned' | 'gamepass';
  products: (CatalogProduct & { access: 'owned' | 'gamepass' })[];
  accessByProductId: Record<string, 'owned' | 'gamepass'>;
  cursor?: string;
  checkedAt: string;
  skippedEntitlements?: number;
}

/** Remote Play's Microsoft sign-in. */
export interface RemotePlayAccount { signedIn: boolean; gamertag?: string }
/** An Xbox console that Remote Play can stream. */
export interface RemotePlayConsole { id: string; name: string; kind: string; power: 'on' | 'sleeping' | 'off' | 'unknown' }
/** A WebRTC network candidate swapped with the console. */
export interface RemotePlayCandidate { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null }

export interface LauncherApi {
  getSnapshot(): Promise<AppSnapshot>;
  refreshBackend(): Promise<BackendStatus>;
  checkBackendUpdate(): Promise<BackendStatus>;
  updateBackend(): Promise<void>;
  rebuildBackend(): Promise<void>;
  refreshRuntime(): Promise<RuntimeStatus>;
  checkRuntimeUpdate(): Promise<RuntimeStatus>;
  checkNexusRuntime(): Promise<RuntimeStatus>;
  installRuntime(): Promise<void>;
  installNexusRuntime(): Promise<void>;
  rollbackRuntimePreview(): Promise<void>;
  refreshAccount(): Promise<AuthStatus>;
  checkKeyring(): Promise<KeyringStatus>;
  startKeyring(): Promise<KeyringStatus>;
  checkLauncherUpdate(): Promise<LauncherUpdate | undefined>;
  setLauncherChannel(channel: LauncherChannel): Promise<LauncherUpdate | undefined>;
  installLauncherUpdate(): Promise<void>;
  restartLauncher(): Promise<void>;
  rollbackLauncherUpdate(): Promise<void>;
  checkGameUpdates(id?: string): Promise<void>;
  readDiagnosticLog(operationId: string): Promise<DiagnosticLog>;
  copyDiagnosticLog(operationId: string): Promise<void>;
  revealDiagnosticLog(operationId: string): Promise<void>;
  readBackendDiagnosticLog(): Promise<DiagnosticLog>;
  login(options?: { player?: boolean }): Promise<void>;
  /** Plain sign-out keeps this device registered; `device` also forgets it, `player` signs out only the Xbox player. */
  logout(options?: { player?: boolean; device?: boolean }): Promise<void>;
  searchCatalog(query: string, cursor?: string): Promise<CatalogSearchResult>;
  getFeaturedCatalog(): Promise<CatalogSearchResult>;
  getRecentGamePassShelf(): Promise<RecentGamePassShelf>;
  /** Official PC Game Pass "recently added" order (Store IDs, newest first). */
  getRecentGamePassOrder(): Promise<string[]>;
  getCatalogCollection(request: StoreCollectionRequest): Promise<CatalogSearchResult>;
  getAccountLibrary(kind: AccountLibraryPage['kind'], cursor?: string, refresh?: boolean): Promise<AccountLibraryPage>;
  startInstall(request: InstallRequest): Promise<string>;
  getInstallPlan(productId: string): Promise<InstallPlan>;
  getGameContent(id: string): Promise<GameContentPlan>;
  installGameContent(id: string, productId: string): Promise<string>;
  updateInstalledGame(id: string): Promise<string>;
  getDownloadCancelOptions(id: string): Promise<DownloadCancelOptions>;
  cancelDownload(id: string, mode?: 'keep' | 'delete-files'): Promise<void>;
  pauseDownload(id: string): Promise<void>;
  /** Continues a paused or waiting download now; the one running goes back to the front of the queue. */
  resumeDownload(id: string): Promise<void>;
  /** Moves a waiting download up (-1) or down (1) in the queue. */
  moveDownload(id: string, offset: number): Promise<void>;
  /** Game folders with a download that never finished. */
  unfinishedInstalls(): Promise<UnfinishedInstall[]>;
  /** Finishes a library game whose download never finished. */
  finishGameInstall(gameId: string): Promise<string>;
  removeDownload(id: string): Promise<void>;
  clearFinishedDownloads(): Promise<void>;
  importGame(path?: string): Promise<Game | null>;
  updateGame(id: string, patch: Partial<Pick<Game, 'title' | 'executable' | 'launchArgs' | 'locale' | 'launchTools'>>): Promise<Game>;
  getGameLocales(id: string): Promise<string[]>;
  removeGame(id: string, mode: 'library' | 'delete-files'): Promise<void>;
  getGameLaunchOptions(id: string): Promise<GameLaunchOptions>;
  getGameDetails(id: string): Promise<GameStoreDetails | undefined>;
  getGameActivity(id: string, refresh?: boolean): Promise<GameActivity>;
  getGameAchievements(id: string, refresh?: boolean): Promise<GameAchievements>;
  /** Fresh achievements for the running game, pushed by the session watcher. */
  onGameAchievements(callback: (value: { gameId: string; achievements: GameAchievements }) => void): () => void;
  onNexusToast(callback: (toast: NexusToast | null) => void): () => void;
  dismissNexusToast(id: string): Promise<void>;
  launchGame(id: string): Promise<void>;
  createGameShortcut(id: string, destination: 'desktop' | 'applications'): Promise<string>;
  addToSteam(id?: string): Promise<string>;
  installGameVcRuntime(id: string): Promise<void>;
  cancelGame(): Promise<void>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  chooseDirectory(defaultPath?: string): Promise<string | null>;
  chooseFile(defaultPath?: string): Promise<string | null>;
  openPath(path: string): Promise<void>;
  onSnapshot(callback: (snapshot: AppSnapshot) => void): () => void;
  onOperationLog(callback: (entry: { scope: string; line: string }) => void): () => void;
  overlayHide(): Promise<void>;
  /** Opens the overlay now, even without a running game. */
  overlayShow(): Promise<void>;
  /** Remote Play's own Microsoft sign-in (apart from Nexus K's Xbox account). */
  remotePlayAccount(): Promise<RemotePlayAccount>;
  /** Opens Microsoft's sign-in for Remote Play. */
  signInRemotePlay(): Promise<RemotePlayAccount>;
  /** Forgets Remote Play's sign-in and ends any stream. */
  signOutRemotePlay(): Promise<void>;
  /** The account's Xbox consoles. */
  remotePlayConsoles(): Promise<RemotePlayConsole[]>;
  /** Wakes a console if needed and starts a streaming session; returns the session's handle. */
  startRemotePlay(consoleId: string): Promise<string>;
  /** Sends the stream's WebRTC offer to the console and returns its answer. */
  remotePlayOffer(session: string, sdp: string): Promise<string>;
  /** Swaps network candidates with the console. */
  remotePlayCandidates(session: string, candidates: RemotePlayCandidate[]): Promise<RemotePlayCandidate[]>;
  /** Ends a streaming session. */
  stopRemotePlay(session: string): Promise<void>;
  /** Re-registers the overlay shortcut so the desktop asks for it again; returns the grabbed key or ''. */
  overlayRebind(): Promise<string>;
  setRuntimeChannel(channel: RuntimeChannel): Promise<RuntimeStatus>;
  experimentalUwpStatus(): Promise<ExperimentalUwpStatus>;
  enableExperimentalUwp(): Promise<ExperimentalUwpStatus>;
  /** Adds a UWP game to the Install Queue: its Store package is downloaded, unpacked by wine-pogue and added to the library.
   * turnOn also turns Experimental UWP Mode on first. Returns the queue entry's ID. */
  installUwpPackage(request: { productId?: string; title?: string; turnOn?: boolean }): Promise<string>;
  disableExperimentalUwp(removeRunner: boolean): Promise<ExperimentalUwpStatus>;
  onExperimentalUwpStatus(listener: (status: ExperimentalUwpStatus) => void): () => void;
  overlayReset(): Promise<{ cleared: number; shortcut: string }>;
  overlaySystem(): Promise<{ session: 'wayland' | 'x11' | 'unknown'; desktop: 'kde' | 'gnome' | 'other'; command: string; canOpenSettings: boolean }>;
  openSystemShortcuts(): Promise<void>;
  overlayOpenLauncher(): Promise<void>;
  /** The shortcut currently grabbed for the overlay, or '' when none is. */
  overlayShortcut(): Promise<string>;
  onOverlayShown(callback: () => void): () => void;
  /** Copies a chosen video into the app's data and returns its media URL. */
  importBackgroundVideo(): Promise<string | null>;
  removeBackgroundVideo(): Promise<void>;
  importBackgroundImage(): Promise<string | null>;
  removeBackgroundImage(): Promise<void>;
  /** A handheld PC or Steam's Gaming Mode, where the Auto layout is Handheld. */
  isHandheldDevice(): boolean;
  isSteamDeck(): boolean;
  /** How this window was created: see-through for frosted glass, with the desktop blurring behind it or
   * not; 'unsupported' in Steam's Gaming Mode. */
  windowGlass(): WindowGlass;
  /** Saves whether the next start creates a see-through window. */
  setWindowGlass(enabled: boolean): Promise<void>;
  /** Closes and starts Nexus K again. */
  relaunchLauncher(): Promise<void>;
  isDemoTour(): boolean;
  getXboxFriends(): Promise<XboxFriend[]>;
  getXboxInbox(): Promise<XboxConversation[]>;
  getXboxConversation(xuid: string): Promise<XboxMessage[]>;
  sendXboxMessage(account: string, xuid: string, text: string): Promise<XboxMessageReceipt>;
  /** Whether the installed backend can send photos (0.2.16 or newer). */
  canSendXboxPhotos(): Promise<boolean>;
  /** Opens a file picker; undefined when cancelled. The token sends this photo once. */
  pickXboxPhoto(): Promise<{ token: string; preview: string; width: number; height: number } | undefined>;
  sendXboxPhoto(account: string, xuid: string, token: string, text: string): Promise<XboxMessageReceipt>;
  /** A photo seen in a conversation, as a data URL. */
  getXboxPhoto(url: string): Promise<string>;
  /** The user's own soundboard sounds (built-ins live in the renderer). */
  listSoundboard(): Promise<{ id: string; name: string }[]>;
  /** Opens a file picker; undefined when cancelled. */
  addSoundboardSound(): Promise<{ id: string; name: string } | undefined>;
  removeSoundboardSound(id: string): Promise<void>;
  getXboxPlayerProfile(xuid: string): Promise<XboxPlayerProfile>;
  /** The signed-in player's full Xbox profile and recently played games. */
  getMyProfile(): Promise<MyProfile>;
  /** Every Microsoft account saved in Nexus K, for the account switcher. */
  getSavedAccounts(): Promise<SavedAccounts>;
  /** Makes a saved account the signed-in one. */
  switchAccount(username: string): Promise<void>;
  /** Signs in with another Microsoft account, keeping the current one to switch back to. */
  addAccount(): Promise<void>;
  /** Removes a saved account from Nexus K. */
  forgetAccount(username: string): Promise<SavedAccounts>;
  /** Xbox players matching a gamertag, friends or not. */
  searchXboxPeople(query: string): Promise<XboxPeoplePage>;
  getXboxRelationship(xuid: string): Promise<XboxRelationship>;
  /** Friend requests and other relationship changes; Xbox enforces who may do what. */
  changeXboxRelationship(account: string, xuid: string, action: XboxRelationshipAction): Promise<void>;
  /** The account Xbox social requests are bound to, or undefined when social is unavailable. */
  getXboxSocialAccount(): Promise<string | undefined>;
}
export interface LauncherApi extends XboxVoiceApi, XboxVoiceControlApi, XboxVoiceHostApi {}

/** A Microsoft account saved in Nexus K. Its gamertag and picture are the last ones seen while it was signed in. */
export interface SavedAccount { username: string; gamertag?: string; avatarDataUrl?: string; active: boolean }
/** `supported`: the backend can keep several accounts. `enabled`: accounts are being kept for switching. */
export interface SavedAccounts { supported: boolean; enabled: boolean; accounts: SavedAccount[] }
export interface MyProfile { details: XboxPlayerDetails; games: XboxProfileGame[] }
