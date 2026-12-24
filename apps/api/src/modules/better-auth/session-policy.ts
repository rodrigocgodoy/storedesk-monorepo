/**
 * How long a signed session cookie is trusted without asking the database.
 * A session ended on the server (sign-out elsewhere, revoked) stays valid on
 * a device for at most this long. Short on purpose: it costs one lookup per
 * user per window. Opening the register offline does not use it (ADR 0004: the
 * POS opens from its saved copy, with no server call).
 */
export const SESSION_COOKIE_CACHE_SECONDS = 30
