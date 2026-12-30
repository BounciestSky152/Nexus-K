import { BrowserWindow, net, session, shell } from 'electron';
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign, type KeyObject } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { RemotePlayAccount, RemotePlayCandidate, RemotePlayConsole } from '../shared/types.js';

// Xbox Remote Play, spoken directly: Nexus K signs in to Xbox Live the way Microsoft's Xbox app does,
// asks Xbox's game streaming service (gssv) for the account's consoles and a streaming session, and
// passes the WebRTC offer and network candidates between the launcher page and the console. The page
// plays the stream itself. Modeled on the MIT-licensed xal-node and xbox-xcloud-player projects.

/** Remote Play signs in as Microsoft's Xbox app for Android, as other open-source Remote Play apps do. */
export const XBOX_APP = { appId: '000000004c20a908', titleId: '328178078', redirect: 'ms-xal-000000004c20a908://auth' } as const;
const SCOPE = 'service::user.auth.xboxlive.com::MBI_SSL';
const TRANSFER_SCOPE = 'service::http://Passport.NET/purpose::PURPOSE_XBOX_CLOUD_CONSOLE_TRANSFER_TOKEN';
const NO_CACHE = 'no-store, must-revalidate, no-cache';
/** Remote Play's sign-in used to live in this web partition; signing in or out now clears it. */
const OLD_PARTITION = 'persist:xbox-remote-play';
const MICROSOFT_DOMAINS = ['live.com', 'microsoft.com', 'microsoftonline.com', 'xboxlive.com', 'xbox.com', 'msauth.net', 'msftauth.net', 'live.net'];

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
type Saved = { refreshToken: string; gamertag?: string };
type Stream = { token: string; base: string; expires: number };
type Session = { path: string; stream: Stream; timer: ReturnType<typeof setInterval> };

/** Microsoft's sign-in and account pages, which the sign-in window may show. */
export function microsoftPage(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && MICROSOFT_DOMAINS.some(domain => hostname === domain || hostname.endsWith(`.${domain}`));
  } catch { return false; }
}

/** Xbox Live's proof-of-possession signature over a POST request, as its `Signature` header. */
export function requestSignature(url: string, authorization: string, body: string, key: KeyObject, now = Date.now()): string {
  const filetime = (BigInt(Math.floor(now / 1000)) + 11644473600n) * 10000000n;
  const version = Buffer.alloc(4); version.writeInt32BE(1);
  const time = Buffer.alloc(8); time.writeBigUInt64BE(filetime);
  const zero = Buffer.alloc(1);
  const data = Buffer.concat([version, zero, time, zero, Buffer.from('POST'), zero, Buffer.from(new URL(url).pathname), zero,
    Buffer.from(authorization), zero, Buffer.from(body), zero]);
  return Buffer.concat([version, time, sign('sha256', data, { key, dsaEncoding: 'ieee-p1363' })]).toString('base64');
}

const CONSOLE_KINDS: Record<string, string> = { XboxSeriesX: 'Xbox Series X', XboxSeriesS: 'Xbox Series S', XboxOne: 'Xbox One', XboxOneS: 'Xbox One S', XboxOneX: 'Xbox One X' };
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);

/** The account's consoles, from Xbox's list. */
export function remoteConsoles(data: unknown): RemotePlayConsole[] {
  const results = data && typeof data === 'object' && Array.isArray((data as { results?: unknown }).results) ? (data as { results: unknown[] }).results : [];
  return results.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const { serverId, deviceName, consoleType, powerState } = item as Record<string, unknown>;
    if (!text(serverId, 64) || !/^[A-Za-z0-9]+$/.test(serverId)) return [];
    const kind = text(consoleType, 40) ? CONSOLE_KINDS[consoleType] ?? consoleType.replace(/([a-z])([A-Z])/g, '$1 $2') : 'Xbox';
    const power = powerState === 'On' ? 'on' : powerState === 'ConnectedStandby' ? 'sleeping' : powerState === 'Off' ? 'off' : 'unknown';
    return [{ id: serverId, name: text(deviceName, 64) ? deviceName : kind, kind, power } satisfies RemotePlayConsole];
  });
}

/**
 * Xbox consoles often offer Teredo addresses (2001:0::/32), which hide the console's public IPv4
 * address and port. Like Microsoft's own player, also offer those as IPv4 candidates.
 */
export function withTeredoCandidates(candidates: RemotePlayCandidate[]): RemotePlayCandidate[] {
  const extra: RemotePlayCandidate[] = [];
  for (const item of candidates) {
    const parts = item.candidate.split(' ');
    const groups = parts.length > 5 ? ipv6Groups(parts[4]) : undefined;
    if (!groups || groups[0] !== 0x2001 || groups[1] !== 0) continue;
    const port = groups[5] ^ 0xffff, high = groups[6] ^ 0xffff, low = groups[7] ^ 0xffff;
    const ipv4 = `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
    for (const [index, value] of [[10, 9002], [11, port]] as const) {
      extra.push({ candidate: `a=candidate:${index} 1 UDP 1 ${ipv4} ${value} typ host `, sdpMid: item.sdpMid, sdpMLineIndex: item.sdpMLineIndex });
    }
  }
  return [...candidates, ...extra];
}

function ipv6Groups(address: string): number[] | undefined {
  if (!/^[0-9a-f:]+$/i.test(address) || !address.includes(':')) return undefined;
  const [head, tail, more] = address.split('::');
  if (more !== undefined) return undefined;
  const left = head ? head.split(':') : [], right = tail === undefined ? [] : tail ? tail.split(':') : [];
  const missing = 8 - left.length - right.length;
  if (tail === undefined ? missing !== 0 : missing < 1) return undefined;
  const groups = [...left, ...Array<string>(tail === undefined ? 0 : missing).fill('0'), ...right].map(group => parseInt(group, 16));
  return groups.length === 8 && groups.every(group => Number.isInteger(group) && group >= 0 && group <= 0xffff) ? groups : undefined;
}

function candidates(value: unknown): RemotePlayCandidate[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const { candidate, sdpMid, sdpMLineIndex } = item as Record<string, unknown>;
    if (typeof candidate !== 'string' || candidate.length > 1024) return [];
    const line = Number(sdpMLineIndex);
    return [{ candidate, sdpMid: typeof sdpMid === 'string' ? sdpMid : sdpMid == null ? null : String(sdpMid), sdpMLineIndex: Number.isInteger(line) && line >= 0 ? line : null }];
  });
}

class HttpError extends Error {
  constructor(readonly what: string, readonly status: number, readonly body: string) { super(`${what} failed (HTTP ${status}).`); }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Device details Xbox's streaming service asks for when a session starts (as Microsoft's Windows Xbox app). */
function deviceInfo(): string {
  return JSON.stringify({
    appInfo: { env: { clientAppId: 'Microsoft.GamingApp', clientAppType: 'native', clientAppVersion: '2203.1001.4.0', clientSdkVersion: '8.5.2', httpEnvironment: 'prod', sdkInstallId: '' } },
    dev: { hw: { make: 'Microsoft', model: 'Surface Pro', sdktype: 'native' }, os: { name: 'Windows 11', ver: '22631.2715', platform: 'desktop' },
      displayInfo: { dimensions: { widthInPixels: 1920, heightInPixels: 1080 }, pixelDensity: { dpiX: 1, dpiY: 1 } } },
  });
}

/** Remote Play's own Microsoft sign-in, kept in a file only this user can read (no keyring prompts). */
export class RemotePlayService {
  private readonly key = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  private saved?: Saved | null;
  private sisu?: { user: string; title: string; device: string; expires: number };
  private stream?: Stream;
  /** Xbox Live's own token (relying party http://xboxlive.com), for console management. */
  private live?: { authorization: string; expires: number };
  private readonly sessions = new Map<string, Session>();
  private readonly fetch: Fetch;
  private readonly now: () => number;

  constructor(private readonly options: { file: () => string; signIn: (url: string) => Promise<string>; locale?: () => string; fetch?: Fetch; now?: () => number; wait?: (ms: number) => Promise<void> }) {
    this.fetch = options.fetch ?? ((url, init) => net.fetch(url, init));
    this.now = options.now ?? Date.now;
  }

  async account(): Promise<RemotePlayAccount> {
    const saved = await this.load();
    return saved ? { signedIn: true, ...saved.gamertag ? { gamertag: saved.gamertag } : {} } : { signedIn: false };
  }

  /** Opens Microsoft's sign-in, then keeps the account for Remote Play. */
  async signIn(): Promise<RemotePlayAccount> {
    const device = await this.deviceToken();
    const verifier = randomBytes(32).toString('base64url');
    const state = randomBytes(32).toString('base64url');
    const response = await this.signed('https://sisu.xboxlive.com/authenticate', {
      AppId: XBOX_APP.appId, TitleId: XBOX_APP.titleId, RedirectUri: XBOX_APP.redirect, DeviceToken: device, Sandbox: 'RETAIL', TokenType: 'code',
      Offers: [SCOPE], Query: { display: 'android_phone', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state },
    }, 'Starting the Microsoft sign-in');
    const { MsaOauthRedirect: page } = await response.json() as { MsaOauthRedirect?: unknown };
    if (typeof page !== 'string' || !microsoftPage(page)) throw new Error('Microsoft did not return a sign-in page. Try again.');
    const redirect = new URL(await this.options.signIn(page));
    const failure = redirect.searchParams.get('error');
    if (failure) throw new Error(failure === 'access_denied' ? 'Sign-in was cancelled.' : `Microsoft sign-in failed: ${redirect.searchParams.get('error_description') || failure}`);
    const code = redirect.searchParams.get('code');
    if (!code || redirect.searchParams.get('state') !== state) throw new Error('Microsoft sign-in did not finish. Try again.');
    const tokens = await this.token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: XBOX_APP.redirect, scope: SCOPE });
    const sisu = await this.authorize(tokens.access_token, device);
    await this.save({ refreshToken: tokens.refresh_token, ...sisu.gamertag ? { gamertag: sisu.gamertag } : {} });
    void session.fromPartition(OLD_PARTITION).clearStorageData().catch(() => undefined);
    return this.account();
  }

  async signOut(): Promise<void> {
    for (const id of [...this.sessions.keys()]) await this.stop(id);
    this.saved = null; this.sisu = undefined; this.stream = undefined; this.live = undefined;
    await fs.rm(this.options.file(), { force: true });
    await session.fromPartition(OLD_PARTITION).clearStorageData().catch(() => undefined);
  }

  async consoles(): Promise<RemotePlayConsole[]> {
    return remoteConsoles(await this.gssv(await this.streaming(), 'GET', '/v6/servers/home?mr=50'));
  }

  /** Wakes the console if needed and starts a streaming session. Returns the session's handle. */
  async start(consoleId: unknown): Promise<string> {
    if (!text(consoleId, 64) || !/^[A-Za-z0-9]+$/.test(consoleId)) throw new Error('That console is not available.');
    const stream = await this.streaming();
    const wake = await this.awake(stream, consoleId);
    let play: { sessionPath?: unknown; sessionId?: unknown };
    try {
      play = await this.gssv(stream, 'POST', '/v5/sessions/home/play', {
        clientSessionId: '', titleId: '', systemUpdateGroup: '', serverId: consoleId, fallbackRegionNames: [],
        settings: { nanoVersion: 'V3;WebrtcTransport.dll', enableTextToSpeech: false, highContrast: 0, locale: this.options.locale?.() || 'en-US', useIceConnection: false,
          timezoneOffsetMinutes: -new Date().getTimezoneOffset(), sdkType: 'web', osName: 'windows' },
      }, { 'X-MS-Device-Info': deviceInfo() }) as { sessionPath?: unknown; sessionId?: unknown };
    } catch (error) { throw this.wakeFailure(wake, error); }
    const route = typeof play.sessionPath === 'string' ? play.sessionPath : typeof play.sessionId === 'string' ? `v5/sessions/home/${play.sessionId}` : '';
    if (!/^\/?v\d+\/sessions\/home\/[A-Za-z0-9-]+$/.test(route)) throw new Error('Xbox did not start a Remote Play session. Try again.');
    const id = randomUUID();
    const entry: Session = { path: `/${route.replace(/^\//, '')}`, stream, timer: setInterval(() => void this.gssv(stream, 'POST', `${entry.path}/keepalive`, {}).catch(() => undefined), 30_000) };
    this.sessions.set(id, entry);
    try { await this.provisioned(entry); } catch (error) { await this.stop(id); throw this.wakeFailure(wake, error); }
    return id;
  }

  /**
   * A console asleep in Sleep mode does not wake for a streaming request. Like Microsoft's Xbox app, wake it
   * through Xbox Live's console management first, then wait until Xbox lists it as on. Returns why waking
   * failed, if it did; the stream is still tried, since the console may wake or answer all the same.
   */
  private async awake(stream: Stream, consoleId: string): Promise<string | undefined> {
    const power = () => this.gssv(stream, 'GET', '/v6/servers/home?mr=50').then(data => remoteConsoles(data).find(item => item.id === consoleId)?.power, () => undefined);
    if (await power() === 'on') return undefined;
    try { await this.wake(consoleId); } catch (error) { return error instanceof Error ? error.message : String(error); }
    const deadline = this.now() + 45_000;
    while (this.now() < deadline) {
      await (this.options.wait ?? sleep)(2500);
      if (await power() === 'on') return undefined;
    }
    return undefined;
  }

  /** Xbox's "Turn on" for a console, as the Xbox app sends it: Power › WakeUp over the RemoteManagement skill. */
  private async wake(consoleId: string): Promise<void> {
    const response = await this.fetch('https://xccs.xboxlive.com/commands', { method: 'POST',
      headers: { Authorization: await this.xboxLive(), Accept: 'application/json', 'Content-Type': 'application/json', 'Cache-Control': NO_CACHE, 'x-xbl-contract-version': '4', skillplatform: 'RemoteManagement' },
      body: JSON.stringify({ destination: 'Xbox', type: 'Power', command: 'WakeUp', sessionId: randomUUID(), sourceId: 'com.microsoft.smartglass', parameters: [{}], linkedXboxId: consoleId }) });
    if (!response.ok) throw new HttpError('Waking your console', response.status, await response.text().catch(() => ''));
    const data = await response.json().catch(() => ({})) as { status?: { errorCode?: unknown; errorMessage?: unknown } };
    const code = data.status?.errorCode;
    if (typeof code === 'string' && code !== 'OK') throw new Error(text(data.status?.errorMessage, 300) ? data.status.errorMessage : `Xbox said ${code}.`);
  }

  /** When the stream failed after waking failed, the wake is the likelier cause: say both. */
  private wakeFailure(wake: string | undefined, error: unknown): unknown {
    if (!wake) return error;
    const reason = error instanceof Error ? error.message : String(error);
    return new Error(`Your console did not wake up (${wake.replace(/\.$/, '')}). Make sure it is in Sleep with remote features on, then try again. ${reason}`);
  }

  /** An Xbox Live token for Xbox's own services, such as console management, as an Authorization header. */
  private async xboxLive(): Promise<string> {
    if (this.live && this.live.expires - this.now() > 60_000) return this.live.authorization;
    const sisu = await this.sisuTokens();
    const xsts = await this.signed('https://xsts.auth.xboxlive.com/xsts/authorize', {
      Properties: { SandboxId: 'RETAIL', DeviceToken: sisu.device, TitleToken: sisu.title, UserTokens: [sisu.user] }, RelyingParty: 'http://xboxlive.com', TokenType: 'JWT',
    }, 'Xbox Live authorization');
    const data = await xsts.json() as { Token?: unknown; NotAfter?: unknown; DisplayClaims?: { xui?: { uhs?: unknown }[] } };
    const uhs = data.DisplayClaims?.xui?.[0]?.uhs;
    if (typeof data.Token !== 'string' || !text(uhs, 64)) throw new Error('Xbox Live did not answer. Try again.');
    const expires = typeof data.NotAfter === 'string' ? Date.parse(data.NotAfter) : NaN;
    this.live = { authorization: `XBL3.0 x=${uhs};${data.Token}`, expires: Number.isFinite(expires) ? expires : this.now() + 3_600_000 };
    return this.live.authorization;
  }

  /** Sends the page's WebRTC offer to the console and returns its answer. */
  async sdp(id: unknown, offer: unknown): Promise<string> {
    const entry = this.session(id);
    if (typeof offer !== 'string' || !offer.startsWith('v=0') || offer.length > 200_000) throw new Error('The stream could not start.');
    await this.gssv(entry.stream, 'POST', `${entry.path}/sdp`, {
      messageType: 'offer', sdp: offer, configuration: {
        chatConfiguration: { bytesPerSample: 2, expectedClipDurationMs: 20, format: { codec: 'opus', container: 'webm' }, numChannels: 1, sampleFrequencyHz: 24000 },
        chat: { minVersion: 1, maxVersion: 1 }, control: { minVersion: 1, maxVersion: 3 }, input: { minVersion: 1, maxVersion: 8 }, message: { minVersion: 1, maxVersion: 1 },
      },
    });
    const answer = await this.exchange(entry, 'sdp') as { sdp?: unknown; status?: unknown };
    if (typeof answer.sdp !== 'string' || answer.status !== undefined && answer.status !== 'success') throw new Error('Your console did not accept the connection. Try again.');
    return answer.sdp;
  }

  /** Swaps network candidates with the console. */
  async ice(id: unknown, local: unknown): Promise<RemotePlayCandidate[]> {
    const entry = this.session(id);
    await this.gssv(entry.stream, 'POST', `${entry.path}/ice`, { iceCandidates: candidates(local).slice(0, 64) });
    return withTeredoCandidates(candidates(await this.exchange(entry, 'ice')));
  }

  async stop(id: unknown): Promise<void> {
    if (typeof id !== 'string') return;
    const entry = this.sessions.get(id);
    if (!entry) return;
    this.sessions.delete(id);
    clearInterval(entry.timer);
    await this.gssv(entry.stream, 'DELETE', entry.path).catch(() => undefined);
  }

  async stopAll(): Promise<void> { await Promise.all([...this.sessions.keys()].map(id => this.stop(id))); }

  private session(id: unknown): Session {
    const entry = typeof id === 'string' ? this.sessions.get(id) : undefined;
    if (!entry) throw new Error('This Remote Play session has ended.');
    return entry;
  }

  private async provisioned(entry: Session): Promise<void> {
    const deadline = this.now() + 120_000;
    for (;;) {
      const status = await this.gssv(entry.stream, 'GET', `${entry.path}/state`) as { state?: unknown; errorDetails?: { code?: unknown; message?: unknown } };
      if (status.state === 'Provisioned') {
        // Like Microsoft's players, read the session's configuration before sending the offer.
        await this.gssv(entry.stream, 'GET', `${entry.path}/configuration`).catch(() => undefined);
        return;
      }
      if (status.state === 'ReadyToConnect') {
        const transfer = await this.token({ grant_type: 'refresh_token', refresh_token: (await this.signedIn()).refreshToken, scope: TRANSFER_SCOPE });
        await this.gssv(entry.stream, 'POST', `${entry.path}/connect`, { userToken: transfer.access_token });
      } else if (status.state === 'Failed') {
        const detail = status.errorDetails ?? {};
        throw new Error(text(detail.message, 300) ? `Your console could not start Remote Play: ${detail.message}` : 'Your console could not start Remote Play. Make sure it is on or in Sleep with remote features enabled.');
      }
      if (this.now() > deadline) throw new Error('Your console took too long to answer. Make sure it is on or in Sleep, then try again.');
      await (this.options.wait ?? sleep)(1000);
    }
  }

  /** Reads the console's side of an SDP or ICE exchange, waiting while it is not ready (HTTP 204). */
  private async exchange(entry: Session, kind: 'sdp' | 'ice'): Promise<unknown> {
    const deadline = this.now() + 30_000;
    for (;;) {
      const response = await this.request(entry.stream, 'GET', `${entry.path}/${kind}`);
      if (response.status === 200) {
        const data = await response.json() as { exchangeResponse?: unknown; errorDetails?: unknown };
        if (typeof data.exchangeResponse !== 'string') throw new Error('Your console did not answer the connection. Try again.');
        return JSON.parse(data.exchangeResponse);
      }
      if (response.status !== 204) throw new HttpError('Connecting to your console', response.status, await response.text().catch(() => ''));
      if (this.now() > deadline) throw new Error('Your console did not answer the connection. Try again.');
      await (this.options.wait ?? sleep)(500);
    }
  }

  private async gssv(stream: Stream, method: string, route: string, body?: unknown, headers: Record<string, string> = {}): Promise<unknown> {
    const response = await this.request(stream, method, route, body, headers);
    if (!response.ok) throw new HttpError('Xbox Remote Play', response.status, await response.text().catch(() => ''));
    const raw = response.status === 204 ? '' : await response.text();
    return raw ? JSON.parse(raw) : {};
  }

  private request(stream: Stream, method: string, route: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return this.fetch(`${stream.base}${route}`, { method, headers: { Authorization: `Bearer ${stream.token}`, Accept: 'application/json', 'Content-Type': 'application/json; charset=utf-8', ...headers },
      ...body === undefined ? {} : { body: JSON.stringify(body) } });
  }

  /** A streaming token for Xbox's Remote Play service and the region to use. */
  private async streaming(): Promise<Stream> {
    if (this.stream && this.stream.expires - this.now() > 60_000) return this.stream;
    const sisu = await this.sisuTokens();
    const xsts = await this.signed('https://xsts.auth.xboxlive.com/xsts/authorize', {
      Properties: { SandboxId: 'RETAIL', DeviceToken: sisu.device, TitleToken: sisu.title, UserTokens: [sisu.user] }, RelyingParty: 'http://gssv.xboxlive.com/', TokenType: 'JWT',
    }, 'Xbox Live authorization');
    const { Token: token } = await xsts.json() as { Token?: unknown };
    const response = await this.fetch('https://xhome.gssv-play-prod.xboxlive.com/v2/login/user', { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cache-Control': NO_CACHE, 'x-gssv-client': 'XboxComBrowser' }, body: JSON.stringify({ token, offeringId: 'xhome' }) });
    if (!response.ok) throw new HttpError('Signing in to Remote Play', response.status, await response.text().catch(() => ''));
    const data = await response.json() as { gsToken?: unknown; durationInSeconds?: unknown; offeringSettings?: { regions?: { baseUri?: unknown; isDefault?: unknown }[] } };
    const regions = Array.isArray(data.offeringSettings?.regions) ? data.offeringSettings.regions : [];
    const region = regions.find(item => item?.isDefault === true) ?? regions[0];
    const base = typeof region?.baseUri === 'string' ? region.baseUri.replace(/\/+$/, '') : '';
    if (typeof data.gsToken !== 'string' || !/^https:\/\/[a-z0-9.-]+\.xboxlive\.com$/i.test(base)) throw new Error('Xbox Remote Play is not available for this account right now.');
    const seconds = typeof data.durationInSeconds === 'number' && data.durationInSeconds > 0 ? data.durationInSeconds : 3600;
    this.stream = { token: data.gsToken, base, expires: this.now() + seconds * 1000 };
    return this.stream;
  }

  private async sisuTokens() {
    if (this.sisu && this.sisu.expires - this.now() > 60_000) return this.sisu;
    const saved = await this.signedIn();
    const tokens = await this.token({ grant_type: 'refresh_token', refresh_token: saved.refreshToken, scope: SCOPE });
    const sisu = await this.authorize(tokens.access_token, await this.deviceToken());
    await this.save({ refreshToken: tokens.refresh_token, ...(sisu.gamertag ?? saved.gamertag) ? { gamertag: sisu.gamertag ?? saved.gamertag } : {} });
    return this.sisu!;
  }

  private async authorize(accessToken: string, device: string) {
    const response = await this.signed('https://sisu.xboxlive.com/authorize', {
      AccessToken: `t=${accessToken}`, AppId: XBOX_APP.appId, DeviceToken: device, Sandbox: 'RETAIL', SiteName: 'user.auth.xboxlive.com', UseModernGamertag: true, ProofKey: this.proofKey(),
    }, 'Xbox Live sign-in');
    const data = await response.json() as { UserToken?: { Token?: unknown; NotAfter?: unknown }; TitleToken?: { Token?: unknown }; DeviceToken?: unknown;
      AuthorizationToken?: { DisplayClaims?: { xui?: { gtg?: unknown; mgt?: unknown }[] } } };
    const user = data.UserToken?.Token, title = data.TitleToken?.Token;
    if (typeof user !== 'string' || typeof title !== 'string') throw new Error('Xbox Live did not accept this account. Make sure it has an Xbox profile.');
    const expires = typeof data.UserToken?.NotAfter === 'string' ? Date.parse(data.UserToken.NotAfter) : NaN;
    this.sisu = { user, title, device: typeof data.DeviceToken === 'string' ? data.DeviceToken : device, expires: Number.isFinite(expires) ? expires : this.now() + 3_600_000 };
    this.stream = undefined; this.live = undefined;
    const claims = data.AuthorizationToken?.DisplayClaims?.xui?.[0];
    const gamertag = text(claims?.mgt, 64) ? claims.mgt : text(claims?.gtg, 64) ? claims.gtg : undefined;
    return { gamertag };
  }

  private async deviceToken(): Promise<string> {
    const response = await this.signed('https://device.auth.xboxlive.com/device/authenticate', {
      Properties: { AuthMethod: 'ProofOfPossession', Id: `{${randomUUID()}}`, DeviceType: 'Android', SerialNumber: `{${randomUUID()}}`, Version: '15.0', ProofKey: this.proofKey() },
      RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT',
    }, 'Xbox Live device sign-in');
    const { Token: token } = await response.json() as { Token?: unknown };
    if (typeof token !== 'string') throw new Error('Xbox Live did not answer. Try again.');
    return token;
  }

  private async token(fields: Record<string, string>): Promise<{ access_token: string; refresh_token: string }> {
    const response = await this.fetch('https://login.live.com/oauth20_token.srf', { method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': NO_CACHE }, body: new URLSearchParams({ client_id: XBOX_APP.appId, ...fields }).toString() });
    const data = await response.json().catch(() => ({})) as { access_token?: unknown; refresh_token?: unknown; error?: unknown };
    if (!response.ok || typeof data.access_token !== 'string') {
      if (fields.grant_type === 'refresh_token' && fields.scope === SCOPE && (data.error === 'invalid_grant' || response.status === 400 || response.status === 401)) {
        await this.signOut();
        throw new Error('Your Remote Play sign-in has expired. Sign in again.');
      }
      throw new HttpError('Microsoft sign-in', response.status, '');
    }
    const refresh = typeof data.refresh_token === 'string' ? data.refresh_token : fields.refresh_token;
    if (!refresh) throw new Error('Microsoft sign-in did not finish. Try again.');
    if (fields.scope !== SCOPE && typeof data.refresh_token === 'string') {
      const saved = await this.load();
      if (saved) await this.save({ ...saved, refreshToken: data.refresh_token });
    }
    return { access_token: data.access_token, refresh_token: refresh };
  }

  private signed(url: string, payload: unknown, what: string): Promise<Response> {
    const body = JSON.stringify(payload);
    return this.fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'Cache-Control': NO_CACHE, 'x-xbl-contract-version': '1',
      Signature: requestSignature(url, '', body, this.key.privateKey, this.now()) } }).then(async response => {
      if (!response.ok) throw new HttpError(what, response.status, await response.text().catch(() => ''));
      return response;
    });
  }

  private proofKey() {
    const { x, y } = this.key.publicKey.export({ format: 'jwk' });
    return { use: 'sig', alg: 'ES256', kty: 'EC', crv: 'P-256', x, y };
  }

  private async signedIn(): Promise<Saved> {
    const saved = await this.load();
    if (!saved) throw new Error('Sign in to use Remote Play.');
    return saved;
  }

  private async load(): Promise<Saved | null> {
    if (this.saved !== undefined) return this.saved;
    try {
      const data = JSON.parse(await fs.readFile(this.options.file(), 'utf8')) as Partial<Saved> & { version?: unknown };
      this.saved = data.version === 1 && text(data.refreshToken, 16_384) ? { refreshToken: data.refreshToken, ...text(data.gamertag, 64) ? { gamertag: data.gamertag } : {} } : null;
    } catch { this.saved = null; }
    return this.saved;
  }

  private async save(saved: Saved): Promise<void> {
    this.saved = saved;
    await fs.mkdir(path.dirname(this.options.file()), { recursive: true });
    const temporary = `${this.options.file()}.${process.pid}.tmp`;
    await fs.writeFile(temporary, JSON.stringify({ version: 1, ...saved }), { mode: 0o600 });
    await fs.rename(temporary, this.options.file());
  }
}

/** Microsoft's sign-in page in a small window of its own; resolves with the Xbox app redirect it ends on. */
export function remotePlaySignInWindow(parent: () => BrowserWindow | null, icon: string): (url: string) => Promise<string> {
  return url => new Promise((resolve, reject) => {
    const owner = parent();
    const isolated = session.fromPartition(`remote-play-sign-in-${randomUUID()}`, { cache: false });
    isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    isolated.setPermissionCheckHandler(() => false);
    const window = new BrowserWindow({
      width: 500, height: 680, title: 'Sign in to Remote Play', icon, autoHideMenuBar: true, backgroundColor: '#ffffff', show: false,
      ...owner && !owner.isDestroyed() ? { parent: owner, modal: true } : {},
      webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    });
    let done = false;
    const finish = (value?: string) => {
      if (done) return;
      done = true;
      if (!window.isDestroyed()) window.destroy();
      if (value) resolve(value); else reject(new Error('Sign-in was closed before it finished.'));
    };
    const redirect = (target: string) => target.toLowerCase().startsWith(XBOX_APP.redirect);
    const check = (event: Electron.Event, target: string) => {
      if (redirect(target)) { event.preventDefault(); finish(target); }
      else if (!microsoftPage(target)) { event.preventDefault(); if (/^https?:\/\//i.test(target)) void shell.openExternal(target).catch(() => undefined); }
    };
    window.webContents.on('will-redirect', check);
    window.webContents.on('will-navigate', check);
    window.webContents.on('did-fail-load', (_event, _code, _description, validated, mainFrame) => { if (mainFrame && redirect(validated)) finish(validated); });
    window.webContents.setWindowOpenHandler(({ url: target }) => { if (/^https?:\/\//i.test(target)) void shell.openExternal(target).catch(() => undefined); return { action: 'deny' }; });
    window.once('ready-to-show', () => window.show());
    window.on('closed', () => finish());
    window.loadURL(url).catch(() => undefined);
  });
}
