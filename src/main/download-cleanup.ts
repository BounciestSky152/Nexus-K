import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { DownloadCancelOptions, DownloadTask } from '../shared/types.js';
import { canonicalInstallPath, installPathsOverlap } from './install-queue.js';

type Proof = { schema: 1; id: string; product: string; directory: string; device: string; inode: string; marker: string; token: string };
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const contains = (parent: string, child: string) => { const relative = path.relative(parent, child); return !relative || !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative); };
const denied = (reason: string): DownloadCancelOptions => ({ deleteFilesAllowed: false, reason });

/** Xodus' checkpoint journal and temporary container: a download that hasn't finished. */
export const partialDownloadFiles = ['.nexus-streaming-v1.jsonl', '.xodus-streaming-tmp.msixvc'];

/** Whether a folder holds a download that never finished: checkpoints or a temporary container, and no finished container. */
export async function unfinishedDownload(directory: string): Promise<boolean> {
  try {
    const entries = new Set(await fs.readdir(directory));
    return !entries.has('.xodus-streaming.msixvc') && partialDownloadFiles.some(name => entries.has(name));
  } catch { return false; }
}

/** Proof is private launcher state, never a flag supplied by renderer/task JSON.
 * Updates, content and untracked installs fail closed. An existing directory is only taken on
 * when it's provably a download: tracked for an earlier queue entry of the same game, or an
 * unfinished Xodus download straight inside the install folder. */
export class DownloadCleanup {
  private readonly root: string;
  constructor(userData: string,
    private readonly removeTree: (directory: string) => Promise<void> = directory => fs.rm(directory, { recursive: true, force: false, maxRetries: 0 }),
    private readonly mountInfo: () => Promise<string> = () => fs.readFile('/proc/self/mountinfo', 'utf8')) { this.root = path.join(userData, 'download-ownership'); }
  private async safeRoot(): Promise<void> {
    const stat = await fs.lstat(this.root);
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.mode & 0o077 || stat.uid !== process.getuid?.()) throw Error('Unsafe ownership directory.');
  }
  private file(id: string): string { if (!uuid.test(id)) throw Error('Untracked installation.'); return path.join(this.root, id + '.json'); }
  private async proof(task: DownloadTask): Promise<Proof> {
    await this.safeRoot();
    const handle = await fs.open(this.file(task.id), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > 4096 || stat.nlink !== 1 || stat.mode & 0o077 || stat.uid !== process.getuid?.()) throw Error('Unsafe ownership record.');
      const value = JSON.parse(await handle.readFile('utf8')) as Proof;
      if (value.schema !== 1 || value.id !== task.id || value.product !== task.productId || value.directory !== task.destination
        || !/^\d+$/.test(value.device) || !/^\d+$/.test(value.inode) || !uuid.test(value.token)
        || value.marker !== `.nexus-download-${value.token}`) throw Error('Ownership mismatch.');
      return value;
    } finally { await handle.close(); }
  }
  private async verify(directory: string, proof: Proof): Promise<void> {
    const stat = await fs.lstat(directory, { bigint: true });
    if (!stat.isDirectory() || stat.isSymbolicLink() || String(stat.dev) !== proof.device || String(stat.ino) !== proof.inode) throw Error('Installation folder changed.');
    const marker = await fs.open(path.join(directory, proof.marker), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const metadata = await marker.stat();
      if (!metadata.isFile() || metadata.nlink !== 1 || metadata.size > 256 || await marker.readFile('utf8') !== proof.token) throw Error('Installation marker changed.');
    } finally { await marker.close(); }
  }
  async prepare(task: DownloadTask, installRoot?: string): Promise<void> {
    if (task.kind !== 'install' || task.gameId) { await fs.mkdir(task.destination, { recursive: true }); return; }
    await fs.mkdir(path.dirname(task.destination), { recursive: true });
    try { await fs.mkdir(task.destination); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      await this.adopt(task, installRoot);
      return;
    }
    await this.record(task);
  }
  /** Takes on a folder that's already there, when it's provably a download. Anything else stays undeletable. */
  private async adopt(task: DownloadTask, installRoot?: string): Promise<void> {
    try {
      if (await this.owned(task)) return;
      // A record for this entry that no longer matches the folder is useless; it'd block a new one.
      await this.safeRoot().then(() => fs.rm(this.file(task.id), { force: true }), () => {});
      if (await this.transfer(task)) return;
      // A download left unfinished, straight inside the install folder.
      if (!installRoot || path.dirname(task.destination) !== await canonicalInstallPath(installRoot)) return;
      if (await unfinishedDownload(task.destination)) await this.record(task);
    } catch { /* It stays undeletable. */ }
  }
  private owned(task: DownloadTask): Promise<boolean> {
    return this.proof(task).then(proof => this.verify(task.destination, proof)).then(() => true, () => false);
  }
  /** Tracked for an earlier queue entry of this game, in this folder: the record moves to this entry. */
  private async transfer(task: DownloadTask): Promise<boolean> {
    const names = await this.safeRoot().then(() => fs.readdir(this.root), () => [] as string[]);
    for (const name of names) {
      const id = name.endsWith('.json') ? name.slice(0, -5) : '';
      if (!uuid.test(id) || id === task.id) continue;
      const proof = await this.proof({ ...task, id }).catch(() => undefined);
      if (!proof || !await this.verify(task.destination, proof).then(() => true, () => false)) continue;
      await fs.writeFile(this.file(task.id), JSON.stringify({ ...proof, id: task.id }), { flag: 'wx', mode: 0o600 });
      await fs.unlink(this.file(id));
      return true;
    }
    return false;
  }
  /** The game a tracked download folder was downloading. */
  async trackedProduct(directory: string): Promise<string | undefined> {
    const names = await this.safeRoot().then(() => fs.readdir(this.root), () => [] as string[]);
    for (const name of names) {
      const id = name.endsWith('.json') ? name.slice(0, -5) : '';
      if (!uuid.test(id)) continue;
      try {
        const value = JSON.parse(await fs.readFile(this.file(id), 'utf8')) as Proof;
        if (value.directory !== directory || !/^[A-Z0-9]{12}$/i.test(value.product)) continue;
        await this.verify(directory, value);
        return value.product;
      } catch { /* Not this folder's record. */ }
    }
    return undefined;
  }
  private async record(task: DownloadTask): Promise<void> {
    // Failure to record ownership must never make a pre-existing directory deletable.
    try {
      if (await fs.realpath(task.destination) !== task.destination) return;
      const stat = await fs.lstat(task.destination, { bigint: true }), token = randomUUID();
      const proof: Proof = { schema: 1, id: task.id, product: task.productId, directory: task.destination,
        device: String(stat.dev), inode: String(stat.ino), marker: `.nexus-download-${token}`, token };
      await fs.writeFile(path.join(task.destination, proof.marker), token, { flag: 'wx', mode: 0o600 });
      await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
      await this.safeRoot();
      await fs.writeFile(this.file(task.id), JSON.stringify(proof), { flag: 'wx', mode: 0o600 });
    } catch { /* Download can continue, but automatic deletion stays unavailable. */ }
  }
  async options(task: DownloadTask, locked: string[], roots: string[], installRoot?: string): Promise<DownloadCancelOptions> {
    if (task.kind === 'update' || task.gameId) return denied('This game is in your library, so its files stay. To delete it, uninstall it from your library.');
    if (task.kind !== 'install') return denied('Add-on files are part of the installed game, so they stay. To delete them, uninstall the game from your library.');
    if (task.status === 'complete') return denied('This game has finished installing. To delete it, uninstall it from your library.');
    if (!await fs.lstat(task.destination).then(() => true, error => (error as NodeJS.ErrnoException).code !== 'ENOENT')) {
      return { deleteFilesAllowed: false, nothingToDelete: true, reason: 'Nothing has been downloaded for this game yet.' };
    }
    // Not started yet: the folder may already hold its earlier progress.
    if (task.status === 'queued' || task.status === 'paused') await this.adopt(task, installRoot);
    try {
      const proof = await this.proof(task), directory = await fs.realpath(task.destination);
      if (directory !== task.destination) return denied('The installation folder changed or contains a symbolic link.');
      await this.verify(directory, proof);
      for (const item of locked) if (installPathsOverlap(directory, await canonicalInstallPath(item))) return denied('Another game or download uses this folder, so its files are kept.');
      for (const item of roots) if (contains(directory, await canonicalInstallPath(item))) return denied('This folder holds more than this game, so its files are kept.');
      return { deleteFilesAllowed: true };
    } catch { return denied('This folder was there before Nexus K downloaded into it, so its files are kept. You can delete it yourself after cancelling.'); }
  }
  private async validateTree(directory: string, device: string): Promise<void> {
    let count = 0;
    const visit = async (current: string): Promise<void> => {
      if (++count > 200_000) throw Error('Too many files to verify safely.');
      const stat = await fs.lstat(current, { bigint: true });
      if (String(stat.dev) !== device || stat.isSymbolicLink() || !stat.isFile() && !stat.isDirectory()) throw Error('Unsafe link, mount or special file in installation.');
      if (stat.isDirectory()) for (const entry of await fs.readdir(current)) await visit(path.join(current, entry));
    };
    // Same-device bind mounts also need explicit rejection, not just st_dev checks.
    const mounts = await this.mountInfo();
    for (const line of mounts.trim().split('\n')) {
      const mount = line.split(' ')[4]?.replace(/\\([0-7]{3})/g, (_match, octal: string) => String.fromCharCode(parseInt(octal, 8)));
      if (mount && contains(directory, mount)) throw Error('Installation contains a mounted filesystem.');
    }
    await visit(directory);
  }
  async remove(task: DownloadTask, locked: string[], roots: string[], installRoot?: string): Promise<void> {
    const options = await this.options(task, locked, roots, installRoot);
    if (!options.deleteFilesAllowed) throw Error(options.reason);
    const proof = await this.proof(task), parent = path.dirname(task.destination);
    const handle = await fs.open(parent, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    let quarantine: string | undefined, moved: string | undefined, deletionStarted = false;
    try {
      const anchor = `/proc/self/fd/${handle.fd}`;
      if (await fs.realpath(anchor) !== parent) throw Error('Installation parent changed.');
      const source = path.join(anchor, path.basename(task.destination));
      await this.verify(source, proof);
      quarantine = await fs.mkdtemp(path.join(anchor, '.nexus-cancel-'));
      moved = path.join(quarantine, 'files');
      await fs.rename(source, moved);
      // An atomic rename cannot accidentally delete a replacement at the old path.
      await this.verify(moved, proof);
      await this.validateTree(await fs.realpath(moved), proof.device);
      await this.verify(moved, proof);
      deletionStarted = true;
      await this.removeTree(moved);
      moved = undefined;
      await fs.unlink(this.file(task.id));
    } catch (error) {
      let recovery = '';
      if (moved) {
        try {
          // Never overwrite another directory created at the original destination.
          const source = path.join(`/proc/self/fd/${handle.fd}`, path.basename(task.destination));
          const exists = await fs.lstat(source).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; });
          if (exists) recovery = ` Remaining files are preserved at ${await fs.realpath(moved)}.`;
          else { await fs.rename(moved, source); moved = undefined; }
        } catch { recovery = ' Remaining files are preserved in the temporary cancellation folder next to the installation.'; }
      }
      throw Error(`${deletionStarted ? 'Cleanup was incomplete; some downloaded files may already have been deleted.' : 'Files were not deleted.'}${recovery} ${error instanceof Error ? error.message : 'Cleanup failed.'}`);
    } finally {
      if (quarantine && !moved) await fs.rmdir(quarantine).catch(() => {});
      await handle.close();
    }
  }

  async complete(task: DownloadTask): Promise<void> {
    try {
      const proof = await this.proof(task); await this.verify(task.destination, proof);
      await fs.unlink(path.join(task.destination, proof.marker)); await fs.unlink(this.file(task.id));
    } catch { /* Ownership metadata must not turn a completed download into a failure. */ }
  }
}
