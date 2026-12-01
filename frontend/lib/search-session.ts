// Keeps a search screen's state across a visit to a listing, so Back does not empty it.
// The storage is passed in (sessionStorage in the app, a fake in tests) and every call
// swallows storage failures: private windows and blocked site data must never break search.

/** The part of the Web Storage interface these helpers use. */
export interface SearchSessionStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/**
 * Reads a saved search snapshot so a screen can restore what the buyer had set.
 *
 * @param storage - the storage to read from, or null/undefined when none is available
 * @param key - the snapshot's storage key
 * @returns the parsed plain object, or null when nothing is saved, the JSON is bad,
 * the value is not a plain object, or the storage throws
 */
export function readSearchSession(
  storage: SearchSessionStorage | null | undefined,
  key: string,
): Record<string, unknown> | null {
  try {
    const raw = storage?.getItem(key)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

/**
 * Saves a search snapshot so it survives navigating to a listing and back.
 *
 * @param storage - the storage to write to, or null/undefined when none is available
 * @param key - the snapshot's storage key
 * @param value - a JSON-serialisable object
 * @returns nothing; a storage or serialisation failure is ignored
 */
export function writeSearchSession(
  storage: SearchSessionStorage | null | undefined,
  key: string,
  value: Record<string, unknown>,
): void {
  try {
    storage?.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or blocked: the state simply is not kept.
  }
}

/**
 * Forgets a saved snapshot, used when the buyer clears their filters.
 *
 * @param storage - the storage to remove from, or null/undefined when none is available
 * @param key - the snapshot's storage key
 * @returns nothing; a storage failure is ignored
 */
export function clearSearchSession(storage: SearchSessionStorage | null | undefined, key: string): void {
  try {
    storage?.removeItem(key)
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}
