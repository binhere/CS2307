/**
 * Decides what a failed session check means for the stored sign-in token.
 *
 * Only the backend rejecting the token (401: expired, malformed, or its account gone) proves the
 * session is over. An aborted request (a page left mid-check, React's development double mount), a
 * network error or a 5xx says nothing about the token, so discarding it then signed people out for
 * no reason.
 */

/** What to do with the stored token after asking the backend who it belongs to. */
export type SessionCheckOutcome = "signed-in" | "rejected" | "unknown"

/**
 * Classify the answer of `GET /api/auth/me`.
 * @param status - the HTTP status, or null when the request never got an answer (abort, network error).
 * @returns "signed-in" for 2xx, "rejected" for 401, "unknown" for everything else.
 */
export function classifySessionCheck(status: number | null): SessionCheckOutcome {
  if (status === null) return "unknown"
  if (status >= 200 && status < 300) return "signed-in"
  if (status === 401) return "rejected"
  return "unknown"
}
