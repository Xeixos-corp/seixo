/**
 * Repeats a session renewal that was cut off while the phone slept.
 *
 * iOS can suspend the app right after it asks for a new session. The server
 * answers, nobody is there to hear it, and on waking -- possibly hours later --
 * the pending request fails. supabase-js then does two things that are each
 * reasonable and together are not: it does not retry, because more than 30 s
 * have passed since it started, and it remembers the failure for 60 s, during
 * which every request goes out with no session and is refused. Opening the app
 * for less than a minute at that moment showed no new messages (seen in the
 * server logs on 2026-12-26). Even refreshSession() is held back, so the only
 * place to fix it is underneath the library, before it sees the failure.
 *
 * Asking again with the same token is safe: when the first answer was lost, the
 * server accepts the previous token and returns the live session. That is why
 * migration 0054 keeps that one.
 */

/** Shorter failures are ordinary bad network, which the library already retries. */
const SLEPT_MS = 10_000;

/** The network may take a moment to come back after waking. */
const SECOND_TRY_DELAY_MS = 1_000;

type Fetch = typeof fetch;

export function withRenewalRetry(base: Fetch): Fetch {
  return async (input, init) => {
    const startedAt = Date.now();
    try {
      return await base(input, init);
    } catch (error) {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (!url.includes('/auth/v1/token?grant_type=refresh_token')) throw error;
      if (Date.now() - startedAt < SLEPT_MS) throw error;
      try {
        return await base(input, init);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, SECOND_TRY_DELAY_MS));
        return base(input, init);
      }
    }
  };
}
