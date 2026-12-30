import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ BrowserWindow: class {}, net: {}, shell: {}, session: { fromPartition: () => ({ clearStorageData: async () => undefined }) } }));
const { microsoftPage, remoteConsoles, requestSignature, RemotePlayService, withTeredoCandidates, XBOX_APP } = await import('./remote-play.js');

describe('Remote Play', () => {
  it('allows only Microsoft sign-in pages in the sign-in window', () => {
    expect(microsoftPage('https://login.live.com/oauth20_authorize.srf?x=1')).toBe(true);
    expect(microsoftPage('https://account.microsoft.com/')).toBe(true);
    expect(microsoftPage('http://login.live.com/')).toBe(false);
    expect(microsoftPage('https://live.com.example.net/')).toBe(false);
    expect(microsoftPage('not a url')).toBe(false);
  });

  it('signs requests the way Xbox Live expects', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const now = Date.UTC(2026, 11, 27, 4, 0, 0);
    const header = Buffer.from(requestSignature('https://sisu.xboxlive.com/authorize?ignored=1', '', '{"a":1}', privateKey, now), 'base64');
    expect(header.length).toBe(76);
    expect(header.readInt32BE(0)).toBe(1);
    const filetime = header.readBigUInt64BE(4);
    expect(filetime).toBe((BigInt(now / 1000) + 11644473600n) * 10000000n);
    const zero = Buffer.alloc(1), time = header.subarray(4, 12);
    const signed = Buffer.concat([header.subarray(0, 4), zero, time, zero, Buffer.from('POST'), zero, Buffer.from('/authorize'), zero, zero, Buffer.from('{"a":1}'), zero]);
    expect(verify('sha256', signed, { key: createPublicKey(publicKey.export({ format: 'pem', type: 'spki' })), dsaEncoding: 'ieee-p1363' }, header.subarray(12))).toBe(true);
  });

  it('lists consoles with friendly names and power states, skipping anything malformed', () => {
    expect(remoteConsoles({ results: [
      { serverId: 'F4001A2B', deviceName: 'Living Room', consoleType: 'XboxSeriesX', powerState: 'ConnectedStandby' },
      { serverId: 'F4002', deviceName: '', consoleType: 'XboxOneS', powerState: 'On' },
      { serverId: 'F4003', deviceName: 'Den', consoleType: 'XboxFutureThing', powerState: 'Off' },
      { serverId: 'bad id!', deviceName: 'Nope' }, null, 'x',
    ] })).toEqual([
      { id: 'F4001A2B', name: 'Living Room', kind: 'Xbox Series X', power: 'sleeping' },
      { id: 'F4002', name: 'Xbox One S', kind: 'Xbox One S', power: 'on' },
      { id: 'F4003', name: 'Den', kind: 'Xbox Future Thing', power: 'off' },
    ]);
    expect(remoteConsoles(undefined)).toEqual([]);
  });

  it('also offers the public IPv4 address hidden in a Teredo candidate', () => {
    const teredo = { candidate: 'a=candidate:2 1 UDP 1 2001:0:338c:24f4:43b:30e3:d2f7:ab34 9002 typ host ', sdpMid: '0', sdpMLineIndex: 0 };
    const local = { candidate: 'a=candidate:1 1 UDP 100 192.168.1.20 9002 typ host ', sdpMid: '0', sdpMLineIndex: 0 };
    expect(withTeredoCandidates([local, teredo]).map(item => item.candidate)).toEqual([local.candidate, teredo.candidate,
      'a=candidate:10 1 UDP 1 45.8.84.203 9002 typ host ', 'a=candidate:11 1 UDP 1 45.8.84.203 53020 typ host ']);
    expect(withTeredoCandidates([{ ...teredo, candidate: 'a=candidate:2 1 UDP 1 2001::338c:24f4:43b:30e3:d2f7:ab34 9002 typ host ' }])).toHaveLength(3);
    expect(withTeredoCandidates([{ ...teredo, candidate: 'a=candidate:2 1 UDP 1 2002::1 9002 typ host ' }])).toHaveLength(1);
  });

  it('signs in, lists consoles, starts a session and swaps the offer and candidates', async () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'remote-play-'));
    const file = path.join(folder, 'remote-play.json');
    const calls: string[] = [];
    let states = ['Provisioning', 'Provisioned'], sdpReady = false;
    const json = (value: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(value), { status: 200, ...init, headers: { 'content-type': 'application/json', ...init.headers } });
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET', route = `${method} ${url.replace(/\?.*$/, '')}`;
      calls.push(route);
      const body = typeof init.body === 'string' ? init.body : '';
      if (url.includes('.xboxlive.com/') && method === 'POST' && /(device|sisu|xsts)\.auth|sisu\./.test(url)) expect((init.headers as Record<string, string>).Signature).toMatch(/^[A-Za-z0-9+/]+=*$/);
      switch (route) {
        case 'POST https://device.auth.xboxlive.com/device/authenticate': return json({ Token: 'device-token' });
        case 'POST https://sisu.xboxlive.com/authenticate':
          expect(JSON.parse(body)).toMatchObject({ AppId: XBOX_APP.appId, RedirectUri: XBOX_APP.redirect, DeviceToken: 'device-token', Query: { code_challenge_method: 'S256' } });
          return json({ MsaOauthRedirect: 'https://login.live.com/oauth20_authorize.srf?client_id=x' }, { headers: { 'X-SessionId': 'session' } });
        case 'POST https://login.live.com/oauth20_token.srf': {
          const form = new URLSearchParams(body);
          expect(form.get('client_id')).toBe(XBOX_APP.appId);
          if (form.get('grant_type') === 'authorization_code') { expect(form.get('code')).toBe('the-code'); expect(form.get('code_verifier')).toBeTruthy(); return json({ access_token: 'access-1', refresh_token: 'refresh-1' }); }
          expect(form.get('refresh_token')).toBe('refresh-1');
          return json({ access_token: 'access-2', refresh_token: 'refresh-2' });
        }
        case 'POST https://sisu.xboxlive.com/authorize':
          expect(JSON.parse(body)).toMatchObject({ AppId: XBOX_APP.appId, DeviceToken: 'device-token', ProofKey: { kty: 'EC', crv: 'P-256', alg: 'ES256' } });
          return json({ UserToken: { Token: 'user-token', NotAfter: '2099-01-01T00:00:00Z' }, TitleToken: { Token: 'title-token' }, DeviceToken: 'device-token', AuthorizationToken: { DisplayClaims: { xui: [{ gtg: 'Player One' }] } } });
        case 'POST https://xsts.auth.xboxlive.com/xsts/authorize':
          expect(JSON.parse(body)).toEqual({ Properties: { SandboxId: 'RETAIL', DeviceToken: 'device-token', TitleToken: 'title-token', UserTokens: ['user-token'] }, RelyingParty: 'http://gssv.xboxlive.com/', TokenType: 'JWT' });
          return json({ Token: 'xsts-token' });
        case 'POST https://xhome.gssv-play-prod.xboxlive.com/v2/login/user':
          expect(JSON.parse(body)).toEqual({ token: 'xsts-token', offeringId: 'xhome' });
          return json({ gsToken: 'gs-token', durationInSeconds: 14400, offeringSettings: { regions: [{ baseUri: 'https://other.gssv-play-prodxhome.xboxlive.com' }, { baseUri: 'https://uks.core.gssv-play-prodxhome.xboxlive.com/', isDefault: true }] } });
      }
      expect(url.startsWith('https://uks.core.gssv-play-prodxhome.xboxlive.com/')).toBe(true);
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer gs-token');
      const route2 = `${method} ${new URL(url).pathname}`;
      switch (route2) {
        case 'GET /v6/servers/home': return json({ results: [{ serverId: 'F4001', deviceName: 'Living Room', consoleType: 'XboxSeriesS', powerState: 'On' }] });
        case 'POST /v5/sessions/home/play':
          expect(JSON.parse(body)).toMatchObject({ serverId: 'F4001', settings: { nanoVersion: 'V3;WebrtcTransport.dll', useIceConnection: false } });
          expect((init.headers as Record<string, string>)['X-MS-Device-Info']).toContain('Microsoft.GamingApp');
          return json({ sessionPath: 'v5/sessions/home/ABC-123' });
        case 'GET /v5/sessions/home/ABC-123/state': return json({ state: states.shift() });
        case 'GET /v5/sessions/home/ABC-123/configuration': return json({ keepAlivePulseInSeconds: 30 });
        case 'POST /v5/sessions/home/ABC-123/sdp': expect(JSON.parse(body)).toMatchObject({ messageType: 'offer', sdp: 'v=0 offer' }); return new Response(null, { status: 202 });
        case 'GET /v5/sessions/home/ABC-123/sdp':
          if (!sdpReady) { sdpReady = true; return new Response(null, { status: 204 }); }
          return json({ exchangeResponse: JSON.stringify({ sdp: 'v=0 answer', status: 'success' }) });
        case 'POST /v5/sessions/home/ABC-123/ice': expect(JSON.parse(body).iceCandidates).toEqual([{ candidate: 'candidate:1 1 udp 1 10.0.0.2 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 }]); return new Response(null, { status: 202 });
        case 'GET /v5/sessions/home/ABC-123/ice': return json({ exchangeResponse: JSON.stringify([{ candidate: 'a=candidate:1 1 UDP 100 192.168.1.20 9002 typ host ', sdpMid: '0', sdpMLineIndex: '0' }, { candidate: 'a=end-of-candidates', sdpMid: '0', sdpMLineIndex: '0' }]) });
        case 'DELETE /v5/sessions/home/ABC-123': return new Response(null, { status: 204 });
      }
      throw new Error(`unexpected ${route2}`);
    });
    const signIn = vi.fn(async (page: string) => {
      expect(page).toBe('https://login.live.com/oauth20_authorize.srf?client_id=x');
      const authenticate = JSON.parse(fetch.mock.calls.find(([url]) => url === 'https://sisu.xboxlive.com/authenticate')![1]!.body as string);
      return `${XBOX_APP.redirect}?code=the-code&state=${authenticate.Query.state}`;
    });
    const service = new RemotePlayService({ file: () => file, signIn, fetch, wait: async () => undefined });
    expect(await service.account()).toEqual({ signedIn: false });
    await expect(service.consoles()).rejects.toThrow('Sign in to use Remote Play.');
    expect(await service.signIn()).toEqual({ signedIn: true, gamertag: 'Player One' });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ version: 1, refreshToken: 'refresh-1', gamertag: 'Player One' });
    expect(statSync(file).mode & 0o777).toBe(0o600);

    // A fresh launch reads the saved sign-in and refreshes it.
    const later = new RemotePlayService({ file: () => file, signIn, fetch, wait: async () => undefined });
    expect(await later.consoles()).toEqual([{ id: 'F4001', name: 'Living Room', kind: 'Xbox Series S', power: 'on' }]);
    expect(JSON.parse(readFileSync(file, 'utf8')).refreshToken).toBe('refresh-2');
    await expect(later.start('../etc')).rejects.toThrow('not available');
    const session = await later.start('F4001');
    expect(calls.indexOf('GET https://uks.core.gssv-play-prodxhome.xboxlive.com/v5/sessions/home/ABC-123/configuration')).toBeGreaterThan(calls.lastIndexOf('GET https://uks.core.gssv-play-prodxhome.xboxlive.com/v5/sessions/home/ABC-123/state'));
    expect(await later.sdp(session, 'v=0 offer')).toBe('v=0 answer');
    expect(await later.ice(session, [{ candidate: 'candidate:1 1 udp 1 10.0.0.2 5000 typ host', sdpMid: '0', sdpMLineIndex: 0, extra: 'dropped' }]))
      .toEqual([{ candidate: 'a=candidate:1 1 UDP 100 192.168.1.20 9002 typ host ', sdpMid: '0', sdpMLineIndex: 0 }, { candidate: 'a=end-of-candidates', sdpMid: '0', sdpMLineIndex: 0 }]);
    await later.stop(session);
    expect(calls.at(-1)).toBe('DELETE https://uks.core.gssv-play-prodxhome.xboxlive.com/v5/sessions/home/ABC-123');
    await expect(later.sdp(session, 'v=0 offer')).rejects.toThrow('has ended');
    expect(calls.filter(call => call.endsWith('/v2/login/user'))).toHaveLength(1);
  });

  /** A signed-in service whose console starts asleep; `wake` answers the console-management command. */
  function sleepingConsole(wake: () => Response) {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'remote-play-'));
    const file = path.join(folder, 'remote-play.json');
    writeFileSync(file, JSON.stringify({ version: 1, refreshToken: 'refresh-1', gamertag: 'Player One' }));
    const calls: string[] = [];
    let power = 'ConnectedStandby', listed = 0;
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET', body = typeof init.body === 'string' ? init.body : '';
      const route = `${method} ${url.replace(/\?.*$/, '').replace('https://uks.core.gssv-play-prodxhome.xboxlive.com', '')}`;
      calls.push(route);
      switch (route) {
        case 'POST https://login.live.com/oauth20_token.srf': return json({ access_token: 'access', refresh_token: 'refresh-2' });
        case 'POST https://device.auth.xboxlive.com/device/authenticate': return json({ Token: 'device-token' });
        case 'POST https://sisu.xboxlive.com/authorize': return json({ UserToken: { Token: 'user-token', NotAfter: '2099-01-01T00:00:00Z' }, TitleToken: { Token: 'title-token' }, DeviceToken: 'device-token' });
        case 'POST https://xsts.auth.xboxlive.com/xsts/authorize': {
          const { RelyingParty } = JSON.parse(body) as { RelyingParty: string };
          return RelyingParty === 'http://xboxlive.com' ? json({ Token: 'live-token', DisplayClaims: { xui: [{ uhs: '1234' }] } }) : json({ Token: 'gssv-token' });
        }
        case 'POST https://xhome.gssv-play-prod.xboxlive.com/v2/login/user': return json({ gsToken: 'gs-token', offeringSettings: { regions: [{ baseUri: 'https://uks.core.gssv-play-prodxhome.xboxlive.com', isDefault: true }] } });
        case 'GET /v6/servers/home':
          listed += 1;
          return json({ results: [{ serverId: 'F4001', deviceName: 'Living Room', consoleType: 'XboxSeriesX', powerState: power }] });
        case 'POST https://xccs.xboxlive.com/commands': {
          expect(init.headers).toMatchObject({ Authorization: 'XBL3.0 x=1234;live-token', 'x-xbl-contract-version': '4', skillplatform: 'RemoteManagement' });
          expect(JSON.parse(body)).toMatchObject({ destination: 'Xbox', type: 'Power', command: 'WakeUp', sourceId: 'com.microsoft.smartglass', linkedXboxId: 'F4001' });
          const answer = wake();
          // The console takes a moment to come up after it is asked.
          if (answer.ok) setTimeout(() => { power = 'On'; }, 0);
          return answer;
        }
        case 'POST /v5/sessions/home/play': return json({ sessionPath: 'v5/sessions/home/ABC-123' });
        case 'GET /v5/sessions/home/ABC-123/state': return json(power === 'On' ? { state: 'Provisioned' } : { state: 'Failed', errorDetails: { message: 'The console is not available.' } });
        case 'GET /v5/sessions/home/ABC-123/configuration': return json({});
        case 'DELETE /v5/sessions/home/ABC-123': return new Response(null, { status: 204 });
      }
      throw new Error(`unexpected ${route}`);
    });
    const service = new RemotePlayService({ file: () => file, signIn: async () => '', fetch, wait: () => new Promise(resolve => setTimeout(resolve, 0)) });
    return { service, calls, listed: () => listed };
  }

  it('wakes a sleeping console the way the Xbox app does, then starts the stream once Xbox lists it as on', async () => {
    const { service, calls, listed } = sleepingConsole(() => new Response(JSON.stringify({ result: 'Success', status: { errorCode: 'OK', errorMessage: null } }), { status: 200 }));
    expect(await service.start('F4001')).toMatch(/^[0-9a-f-]{36}$/);
    const woke = calls.indexOf('POST https://xccs.xboxlive.com/commands');
    expect(woke).toBeGreaterThan(-1);
    expect(woke).toBeLessThan(calls.indexOf('POST /v5/sessions/home/play'));
    expect(listed()).toBeGreaterThanOrEqual(2);
  });

  it('says the console did not wake when waking it and then the stream both fail', async () => {
    const { service, calls } = sleepingConsole(() => new Response('', { status: 403 }));
    await expect(service.start('F4001')).rejects.toThrow(/did not wake up \(Waking your console failed \(HTTP 403\)\).*The console is not available/);
    expect(calls.at(-1)).toBe('DELETE /v5/sessions/home/ABC-123');
  });

  it('signs out when Microsoft no longer accepts the saved sign-in', async () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'remote-play-'));
    const file = path.join(folder, 'remote-play.json');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(file, JSON.stringify({ version: 1, refreshToken: 'old', gamertag: 'Player One' }));
    const fetch = vi.fn(async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }));
    const service = new RemotePlayService({ file: () => file, signIn: async () => '', fetch });
    expect(await service.account()).toEqual({ signedIn: true, gamertag: 'Player One' });
    await expect(service.consoles()).rejects.toThrow('expired');
    expect(await service.account()).toEqual({ signedIn: false });
    expect(() => statSync(file)).toThrow();
  });
});
