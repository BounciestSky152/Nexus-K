/** Fixed content-licensing metadata only, never provider messages or license data. */
export const contentLicenseStages = new Set([
  'content-timeout', 'content-request', 'content-http', 'content-size', 'content-read',
  'content-json', 'content-schema', 'content-not-entitled', 'content-empty-keys',
  'content-base64', 'content-utf8', 'content-xml', 'content-license-blob', 'content-parsed',
]);

export function contentLicenseDiagnostic(line: string): { stage: string; status?: number } | undefined {
  if (line.length > 128 || /[\r\n]/.test(line)) return;
  const match = /^NEXUS_CONTENT_LICENSE_DIAGNOSTIC_V1 ([a-z0-9-]{1,60}) (0|[1-5][0-9]{2})$/.exec(line);
  if (!match || !contentLicenseStages.has(match[1])) return;
  const status = Number(match[2]);
  return { stage: match[1], status: status || undefined };
}

export function contentLicenseFailure(log: string[]): string | undefined {
  let last: ReturnType<typeof contentLicenseDiagnostic>;
  for (const line of log.slice(-256)) {
    const record = contentLicenseDiagnostic(line);
    if (record) last = record.stage === 'content-parsed' ? undefined : record;
  }
  if (!last) return;
  const owned = 'Check that you own this edition, that your Game Pass is active, and that your Store region is right.';
  if (last.stage === 'content-http') {
    if (last.status === 401) return 'Your Microsoft sign-in has expired. Sign in again in Settings, then Retry.';
    if (last.status === 403) return `Microsoft won't give this account a licence for this download (HTTP 403). ${owned}`;
    if (last.status === 429) return 'Microsoft\'s licence service is busy and asked Nexus K to slow down. Wait a few minutes, then Retry.';
    if (last.status && last.status >= 500) return `Microsoft's licence service is having problems (HTTP ${last.status}). Try again later.`;
    return 'Microsoft\'s licence service sent an answer Nexus K didn\'t expect. Try again later.';
  }
  if (last.stage === 'content-timeout') return 'Microsoft\'s licence service didn\'t answer in time. Check your connection, then Retry.';
  if (last.stage === 'content-request' || last.stage === 'content-read') return 'Nexus K couldn\'t reach Microsoft\'s licence service. Check your connection, then Retry.';
  if (last.stage === 'content-not-entitled') return `This account doesn't have a licence for this download. ${owned}`;
  if (last.stage === 'content-size') return 'Microsoft\'s licence service sent back far more than a licence, so Nexus K stopped. Try again later.';
  return 'Microsoft\'s licence service sent back a licence Nexus K couldn\'t read. Try again later.';
}
