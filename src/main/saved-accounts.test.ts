import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AccountPictures, parseSavedAccounts, savedAccountArgs, savedAccountName } from './saved-accounts';

const picture = 'data:image/png;base64,iVBORw0KGgo=';
const folders: string[] = [];
afterEach(async () => { await Promise.all(folders.splice(0).map(folder => rm(folder, { recursive: true, force: true }))); });

describe('saved accounts', () => {
  it('reads the backend\'s list and drops anything that isn\'t an account name', () => {
    expect(parseSavedAccounts('log line\n{"enabled":true,"accounts":["a@example.test","b@example.test","a@example.test","bad\\u0000name",7],"active":"a@example.test"}\n'))
      .toEqual({ enabled: true, accounts: ['a@example.test', 'b@example.test'], active: 'a@example.test' });
    expect(parseSavedAccounts('{"enabled":false,"accounts":[],"active":null}')).toEqual({ enabled: false, accounts: [], active: undefined });
    expect(() => parseSavedAccounts('{"accounts":[]}')).toThrow();
    expect(() => parseSavedAccounts('not json')).toThrow();
  });
  it('passes names after = so one starting with a dash stays a name', () => {
    expect(savedAccountArgs()).toEqual(['saved-accounts', '--json']);
    expect(savedAccountArgs({ enable: true })).toEqual(['saved-accounts', '--json', '--enable']);
    expect(savedAccountArgs({ use: '--forget' })).toEqual(['saved-accounts', '--json', '--use=--forget']);
    expect(savedAccountArgs({ forget: 'b@example.test' })).toEqual(['saved-accounts', '--json', '--forget=b@example.test']);
  });
  it('only switches to or removes an account that is saved', () => {
    const list = { enabled: true, accounts: ['a@example.test'], active: 'a@example.test' };
    expect(savedAccountName('a@example.test', list)).toBe('a@example.test');
    expect(() => savedAccountName('c@example.test', list)).toThrow(/isn.t saved/);
    expect(() => savedAccountName(['a@example.test'], list)).toThrow();
  });
  it('remembers each account\'s gamertag and picture privately, without storing the account name', async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'nexus-pictures-')); folders.push(folder);
    const file = path.join(folder, 'account-pictures.json');
    const pictures = new AccountPictures(file);
    await pictures.remember('a@example.test', { gamertag: 'Alpha', avatarDataUrl: picture });
    await pictures.remember('b@example.test', { gamertag: 'Bravo', avatarDataUrl: 'https://example.test/not-a-data-url.png' });
    expect(await new AccountPictures(file).get(['a@example.test', 'b@example.test', 'c@example.test']))
      .toEqual({ 'a@example.test': { gamertag: 'Alpha', avatarDataUrl: picture }, 'b@example.test': { gamertag: 'Bravo' } });
    const text = await readFile(file, 'utf8');
    expect(text).not.toContain('example.test');
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    await pictures.forget('a@example.test');
    expect(await new AccountPictures(file).get(['a@example.test', 'b@example.test'])).toEqual({ 'b@example.test': { gamertag: 'Bravo' } });
  });
  it('keeps the 16 most recently seen accounts', async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'nexus-pictures-')); folders.push(folder);
    const pictures = new AccountPictures(path.join(folder, 'account-pictures.json'));
    for (let index = 0; index < 18; index++) await pictures.remember(`p${index}@example.test`, { gamertag: `Player${index}` });
    const kept = await pictures.get(Array.from({ length: 18 }, (_, index) => `p${index}@example.test`));
    expect(Object.keys(kept)).toHaveLength(16);
    expect(kept['p0@example.test']).toBeUndefined();
    expect(kept['p17@example.test']).toEqual({ gamertag: 'Player17' });
  });
});
