// Saved Microsoft accounts: the backend's `saved-accounts` command keeps several accounts signed in so Nexus K can
// switch between them, and this remembers each one's gamertag and picture for the account switcher.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export interface SavedAccountList { enabled: boolean; accounts: string[]; active?: string }
export interface AccountPicture { gamertag: string; avatarDataUrl?: string }

const accountName = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 320 && !/[\x00-\x1f\x7f]/.test(value);
const gamertag = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim()) && value.length <= 128 && !/[\x00-\x1f\x7f]/.test(value);
const picture = (value: unknown): value is string => typeof value === 'string' && value.length < 1_500_000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value);

/** Reads `saved-accounts --json`: `{ enabled, accounts, active }`. */
export function parseSavedAccounts(output: string): SavedAccountList {
  const line = output.split('\n').reverse().find(entry => entry.trimStart().startsWith('{'));
  const value = JSON.parse(line ?? '') as Record<string, unknown>;
  if (typeof value.enabled !== 'boolean' || !Array.isArray(value.accounts)) throw Error('The backend sent an unexpected list of saved accounts.');
  return { enabled: value.enabled, accounts: [...new Set(value.accounts.filter(accountName))].slice(0, 32), active: accountName(value.active) ? value.active : undefined };
}

/** Arguments for `saved-accounts`. A name is passed after `=`, so one that starts with "-" can't read as an option. */
export function savedAccountArgs(action: { use?: string; forget?: string; enable?: boolean } = {}): string[] {
  if (action.use !== undefined) return ['saved-accounts', '--json', `--use=${action.use}`];
  if (action.forget !== undefined) return ['saved-accounts', '--json', `--forget=${action.forget}`];
  return ['saved-accounts', '--json', ...action.enable ? ['--enable'] : []];
}

/** A name from the renderer, accepted only when it is one of the saved accounts. */
export function savedAccountName(value: unknown, list: SavedAccountList): string {
  if (!accountName(value) || !list.accounts.includes(value)) throw Error('That account isn\u2019t saved in Nexus K any more. Open the account list again.');
  return value;
}

/** The gamertag and picture each account had when it was last signed in, keyed by a hash of the account name so the
 * file holds no email addresses. At most 16 accounts, private to this user. */
export class AccountPictures {
  private values?: Promise<Map<string, AccountPicture>>;
  private disk: Promise<void> = Promise.resolve();
  constructor(private readonly file: string) {}
  private key(account: string): string { return createHash('sha256').update(account).digest('hex'); }
  private load(): Promise<Map<string, AccountPicture>> {
    this.values ??= (async () => {
      const values = new Map<string, AccountPicture>();
      try {
        const stat = await fs.lstat(this.file);
        if (!stat.isFile() || stat.size > 24_000_000 || (stat.mode & 0o077) || stat.uid !== process.getuid?.()) return values;
        const parsed = JSON.parse(await fs.readFile(this.file, 'utf8')) as { schema?: unknown; pictures?: Record<string, { gamertag?: unknown; avatarDataUrl?: unknown }> };
        if (parsed.schema !== 1 || !parsed.pictures || typeof parsed.pictures !== 'object') return values;
        for (const [key, value] of Object.entries(parsed.pictures).slice(-16)) {
          if (/^[0-9a-f]{64}$/.test(key) && value && gamertag(value.gamertag)) values.set(key, { gamertag: value.gamertag.trim(), avatarDataUrl: picture(value.avatarDataUrl) ? value.avatarDataUrl : undefined });
        }
      } catch { /* A missing or damaged file only means no pictures yet. */ }
      return values;
    })();
    return this.values;
  }
  private save(values: Map<string, AccountPicture>): Promise<void> {
    this.disk = this.disk.catch(() => undefined).then(async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
      const temporary = `${this.file}.${randomUUID()}`;
      try {
        await fs.writeFile(temporary, JSON.stringify({ schema: 1, pictures: Object.fromEntries(values) }), { flag: 'wx', mode: 0o600 });
        await fs.rename(temporary, this.file);
      } finally { await fs.rm(temporary, { force: true }); }
    }).catch(() => { /* Optional cache. */ });
    return this.disk;
  }
  async get(accounts: readonly string[]): Promise<Record<string, AccountPicture>> {
    const values = await this.load();
    return Object.fromEntries(accounts.flatMap(account => { const value = values.get(this.key(account)); return value ? [[account, value]] : []; }));
  }
  async remember(account: string, value: AccountPicture): Promise<void> {
    if (!accountName(account) || !gamertag(value.gamertag)) return;
    const values = await this.load(), key = this.key(account);
    const next = { gamertag: value.gamertag.trim(), avatarDataUrl: picture(value.avatarDataUrl) ? value.avatarDataUrl : undefined };
    const current = values.get(key);
    if (current && current.gamertag === next.gamertag && current.avatarDataUrl === next.avatarDataUrl) return;
    values.delete(key); values.set(key, next);
    while (values.size > 16) values.delete(values.keys().next().value!);
    await this.save(values);
  }
  async forget(account: string): Promise<void> {
    const values = await this.load();
    if (values.delete(this.key(account))) await this.save(values);
  }
}
