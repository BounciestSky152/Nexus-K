/** Nexus K's GitHub repository. It publishes the launcher, the Xodus backend and the Nexus runtime. */
export const NEXUS_K_REPOSITORY = 'BounciestSky152/Nexus-K';

/**
 * True when `url` is github.com's download link for asset `name` of release `tag` on `repository`. GitHub gives
 * links under a repository's current name, and Nexus K's has been renamed more than once (xodus-nexus-kay,
 * xodus-nexus-k, Nexus-K), so the name may differ from the one asked for. The owner may not. Case is ignored.
 */
export function isReleaseDownload(url: unknown, repository: string, tag: string, name: string): boolean {
  const suffix = `/releases/download/${encodeURIComponent(tag)}/${name}`;
  if (typeof url !== 'string' || !url.startsWith('https://github.com/') || !url.endsWith(suffix)) return false;
  const [owner = '', repo = '', ...rest] = url.slice('https://github.com/'.length, -suffix.length).split('/');
  const [askedOwner = ''] = repository.split('/');
  return rest.length === 0 && /^[A-Za-z0-9-]+$/.test(owner) && /^[A-Za-z0-9._-]+$/.test(repo) && owner.toLowerCase() === askedOwner.toLowerCase();
}
