const COMMON: Record<string, string> = {
  'permission-denied': 'errors.permissionDenied',
  unauthenticated: 'errors.signedOut',
  unavailable: 'errors.offline',
  'deadline-exceeded': 'errors.offline',
};

/**
 * The i18n key to show when a callable fails.
 *
 * "Something went wrong" for every failure hid an access misconfiguration in
 * production for months: the console was empty and the banner said nothing.
 * The code always goes to the console, and the common ones get a message that
 * says what happened. `overrides` lets a screen say what a code means for it,
 * e.g. a failed precondition on a payout is an insufficient balance.
 */
export function callableErrorKey(error: unknown, overrides: Record<string, string> = {}): string {
  const e = error as { code?: unknown; message?: unknown } | null;
  const full = typeof e?.code === 'string' ? e.code : undefined;
  console.warn('callable failed:', full ?? error, typeof e?.message === 'string' ? e.message : undefined);
  // the client SDK prefixes server codes with "functions/"
  const code = full?.replace(/^functions\//, '');
  if (!code) return 'common.error';
  return overrides[code] ?? COMMON[code] ?? 'common.error';
}
