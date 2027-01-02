import type { BackendCapabilities } from './types.js';
import { contentLicenseFailure } from './content-license.js';
import { transferFailure } from './transfer-failure.js';

const COMMAND_LINE = /^[ \t]{2}([a-z][a-z0-9-]+)[ \t]{2,}/gm;

/** package.json must hold semver, so a four-part release such as 0.0.49.1 is
 * stored there as "0.0.49-1". Tags, installers and the app show 0.0.49.1. */
export function releaseVersion(version: string): string {
  return version.trim().replace(/^(\d+\.\d+\.\d+)-(\d+)$/, '$1.$2');
}

// Loose semver comparison ("v1.2.3-rc" style tags included): true when the
// candidate version is strictly newer than the current one.
export function isNewerVersion(candidate: string | undefined, current: string): boolean {
  if (!candidate) return false;
  const parse = (value: string) => value.trim().replace(/^v/i, '').split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const left = parse(candidate);
  const right = parse(current);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

export function parseBackendHelp(help: string): BackendCapabilities {
  const commands = [...help.matchAll(COMMAND_LINE)].map((match) => match[1]);
  const version = help.match(/xodus-cli\s+([\w.+-]+)/i)?.[1];
  return {
    commands,
    account: commands.includes('account'),
    profile: commands.includes('profile'),
    gameActivity: commands.includes('game-activity'),
    achievements: commands.includes('achievements'),
    library: commands.includes('library'),
    nativeSocial: commands.includes('native-social'),
    login: commands.includes('login'),
    externalAuth: /(?:^|\s)--external-webview-stdio(?:\s|$)/m.test(help),
    portableCredentials: /(?:^|\s)--credential-store(?:\s|$)/m.test(help),
    logout: commands.includes('logout'),
    savedAccounts: commands.includes('saved-accounts'),
    offlinePc: commands.includes('offline-pc'),
    download: commands.includes('download'),
    streaming: commands.includes('streaming'),
    run: commands.includes('run'),
    version,
  };
}

export function stripAnsi(value: string): string {
  // ANSI CSI/OSC sequences emitted by indicatif and tracing. Each OSC ends at
  // its first BEL or ESC-backslash terminator; visible text between two
  // terminated sequences (for example OSC 8 hyperlink wraps) must survive.
  return value
    .replace(/\u001b\](?:[^\u0007\u001b]|\u001b(?!\\))*(?:\u0007|\u001b\\)/g, '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\r/g, '\n');
}

export function progressFromLine(line: string): number | null {
  const explicit = line.match(/(?:^|\s)(100|\d{1,2}(?:\.\d+)?)%/);
  if (explicit) return Math.min(100, Number(explicit[1]));
  const bytes = progressBytesFromLine(line);
  return bytes ? Math.min(100, (bytes.current / bytes.total) * 100) : null;
}

export function progressBytesFromLine(line: string): { current: number; total: number } | null {
  const bytes = line.match(/([\d.]+)\s*(B|KiB|MiB|GiB|TiB|KB|MB|GB|TB)\s*\/\s*([\d.]+)\s*(B|KiB|MiB|GiB|TiB|KB|MB|GB|TB)/i);
  if (!bytes) return null;
  const units: Record<string, number> = { b: 1, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4, kb: 1000, mb: 1000 ** 2, gb: 1000 ** 3, tb: 1000 ** 4 };
  const current = Number(bytes[1]) * units[bytes[2].toLowerCase()];
  const total = Number(bytes[3]) * units[bytes[4].toLowerCase()];
  return Number.isFinite(current) && Number.isFinite(total) && total > 0 ? { current, total } : null;
}

/** Problems named in the backend's own words, checked against its last lines, newest first. */
const knownFailures: [RegExp, string][] = [
  [/no space left|ENOSPC|disk (is )?full|not enough (free |disk )?space|insufficient (disk )?space/i, 'The install drive is full. Free up some space, then Retry to pick up where it left off.'],
  [/read-only file system|EROFS/i, 'The install drive is read-only. Choose another install folder in Settings, or make the drive writable.'],
  [/permission denied|EACCES|EPERM|access is denied/i, 'Nexus K isn\'t allowed to write to the install folder. Check its permissions, then Retry.'],
  [/(folder|destination|directory) is (locked|in use)|already (locked|in use)|could not (acquire|take) (the )?lock|another (process|download) is (writing|using)/i, 'Another download is already writing to this game\'s folder. Wait for it to finish, then Retry.'],
  [/token (has )?expired|refresh token|invalid_grant|sign in again|not signed in|login required|re-?authenticat/i, 'Your Microsoft sign-in has expired. Sign in again in Settings, then Retry.'],
  [/not entitled|no (valid )?licen[cs]e|do(es)? not own|not owned|purchase required|entitlement (check )?failed/i, 'This account doesn\'t have a licence for this game. Check that you own this edition, that your Game Pass is active, and that your Store region is right.'],
  [/not available in (your|this) (market|region|country)|market (is )?not (available|supported)/i, 'This game isn\'t sold in your Store region. Change the region in Settings, or check the game\'s Store page.'],
  [/no (supported |downloadable )?(windows\.desktop |pc |msixvc )?package|package not found|product not found/i, 'Microsoft didn\'t offer a PC package of this game that Xodus can install. It may not be sold in your Store region.'],
  [/getaddrinfo|ENOTFOUND|EAI_AGAIN|network is unreachable|connection (refused|reset)|ECONNRESET|ECONNREFUSED|dns error|timed out/i, 'Nexus K couldn\'t reach Microsoft\'s servers. Check your internet connection, then Retry to pick up where it left off.'],
];

/** What went wrong with a download, in plain words: the backend's own diagnostics first, then what its last lines
 *  name, then how it ended. Raw output only follows a plain sentence, never replaces it. */
export function downloadFailure(log: string[], exitCode: number): string {
  const transfer = transferFailure(log);
  if (transfer) return transfer;
  const licensing = contentLicenseFailure(log);
  if (licensing) return licensing;
  const lines = [...log].slice(-60).reverse().filter((line) =>
    line.trim().length > 0
    && !/^NEXUS_[A-Z0-9_]+ /.test(line)
    && !/^\d+% ·/.test(line)
    && !/^note: run with\b.*RUST_BACKTRACE=/i.test(line)
    && !/^session terminated/i.test(line)
    && !/^script done/i.test(line));
  // Only the last few lines say why it stopped: older ones are often warnings it recovered from.
  for (const line of lines.slice(0, 3)) for (const [pattern, message] of knownFailures) if (pattern.test(line)) return message;
  if (exitCode === 137 || exitCode === 9) return 'Linux stopped the download, usually because the PC ran out of memory. Close some programs, then Retry to pick up where it left off.';
  if (exitCode === 143 || exitCode === 15) return 'Something outside Nexus K stopped the download. Retry to pick up where it left off.';
  // Web links can carry signed tokens, so they never reach the screen.
  const detail = lines[0]?.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[link]');
  return detail ? `The download stopped unexpectedly. Retry to pick up where it left off. Xodus reported: ${detail.slice(0, 300)}`
    : 'The download stopped unexpectedly. Retry to pick up where it left off.';
}

export function safeProductId(value: string): string {
  const normalized = value.trim().toUpperCase();
  if (!/^[A-Z0-9-]{6,40}$/.test(normalized)) {
    throw new Error('Enter a valid Store/Product ID (6–40 characters: A–Z, 0–9, or a hyphen).');
  }
  return normalized;
}

// Estimated time remaining for a download, derived from the transfer rate
// Xodus reports (for example "86.4 MiB/s") and the byte counters.
export function estimateTimeRemaining(transferRate: string | undefined, downloadedBytes: number | null | undefined, totalBytes: number | null | undefined): string | undefined {
  if (!transferRate || downloadedBytes == null || totalBytes == null) return undefined;
  const remaining = totalBytes - downloadedBytes;
  if (remaining <= 0) return undefined;
  const match = transferRate.trim().match(/^([\d.]+)\s*(KiB|MiB|GiB|TiB|KB|MB|GB|TB|B)\/s$/i);
  if (!match) return undefined;
  const binary: Record<string, number> = { b: 1, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 };
  const decimal: Record<string, number> = { b: 1, kb: 1000, mb: 1000 ** 2, gb: 1000 ** 3, tb: 1000 ** 4 };
  const unit = match[2].toLowerCase();
  const multiplier = binary[unit] ?? decimal[unit];
  const bytesPerSecond = Number(match[1]) * multiplier;
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return undefined;
  const seconds = remaining / bytesPerSecond;
  if (!Number.isFinite(seconds)) return undefined;
  const rounded = Math.round(seconds);
  if (rounded < 60) return `~${rounded}s left`;
  const minutes = Math.round(rounded / 60);
  if (minutes < 60) return `~${minutes}m left`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `~${hours}h ${minutes % 60}m left`;
  return `~${Math.floor(hours / 24)}d ${hours % 24}h left`;
}
