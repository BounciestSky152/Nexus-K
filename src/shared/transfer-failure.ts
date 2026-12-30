/** Strict metadata from the downloader, never raw CDN URLs or provider messages. */
export const transferStages = new Set([
  'transfer-headers-timeout', 'transfer-idle-timeout', 'transfer-request', 'transfer-read',
  'transfer-eof', 'transfer-http', 'transfer-range', 'transfer-encoding', 'transfer-size',
  'transfer-io', 'transfer-cancelled',
  // Backend 0.2.25 and newer follow transfer-io with one of these when the disk is the cause.
  'transfer-storage-full', 'transfer-quota', 'transfer-read-only', 'transfer-denied',
  'metadata-http', 'metadata-headers-timeout', 'metadata-request', 'metadata-encoding', 'metadata-invalid',
]);
export function transferDiagnostic(line: string): { stage: string; status?: number } | undefined {
  if (line.length > 128 || /[\r\n]/.test(line)) return;
  const match = /^NEXUS_TRANSFER_DIAGNOSTIC_V1 ([a-z-]{1,50}) (0|[1-5][0-9]{2})$/.exec(line);
  if (!match || !transferStages.has(match[1])) return;
  const status = Number(match[2]);
  return { stage: match[1], status: status || undefined };
}
export function transferFailure(log: string[]): string | undefined {
  let record: ReturnType<typeof transferDiagnostic>;
  for (const line of log.slice(-256)) {
    const next = transferDiagnostic(line);
    if (next && next.stage !== 'transfer-cancelled') record = next;
  }
  if (!record) return;
  const resume = 'What\'s downloaded is kept, so Retry picks up where it left off.';
  const code = record.status ? ` (HTTP ${record.status})` : '';
  switch (record.stage) {
    case 'metadata-http': case 'transfer-http':
      if (record.status === 401 || record.status === 403) return `Microsoft's download server turned the download link down${code}. This usually clears up on its own: Retry gets a fresh link. ${resume}`;
      if (record.status === 429) return `Microsoft's download server is busy and asked Nexus K to slow down${code}. Wait a few minutes, then Retry. ${resume}`;
      if (record.status && record.status >= 500) return `Microsoft's download server is having problems${code}. Try again later. ${resume}`;
      return `Microsoft's download server sent an answer Nexus K didn't expect${code}. ${resume}`;
    case 'metadata-headers-timeout': case 'transfer-headers-timeout': return `Microsoft's download server stopped answering. Check your connection, then Retry. ${resume}`;
    case 'transfer-idle-timeout': return `The download stalled: no data arrived for a while. Check your connection, then Retry. ${resume}`;
    case 'metadata-request': case 'transfer-request': case 'transfer-read': case 'transfer-eof': return `The connection dropped before the download finished. Check your connection, then Retry. ${resume}`;
    case 'metadata-encoding': case 'transfer-range': case 'transfer-encoding': case 'transfer-size': return `Part of the download arrived damaged, so Nexus K threw it away rather than install it. ${resume}`;
    case 'metadata-invalid': return `The game's package details came back unreadable. Retry in a few minutes. ${resume}`;
    case 'transfer-io': return `Nexus K couldn't write the game's files. Check there's free space on the install drive and that you can write to the folder. ${resume}`;
    case 'transfer-storage-full': return `The install drive is full. Free up some space. ${resume}`;
    case 'transfer-quota': return `Your disk quota on the install drive is used up. Free up some space or raise the quota. ${resume}`;
    case 'transfer-read-only': return `The install drive is read-only. Choose another install folder in Settings, or make the drive writable. ${resume}`;
    case 'transfer-denied': return `Nexus K isn't allowed to write to the install folder. Check the folder's permissions. ${resume}`;
  }
}
