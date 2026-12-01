// The listings a buyer picked to compare side by side (at most COMPARE_LIMIT). The pick lives in
// localStorage so it survives navigation and reloads, and in memory as well, so a blocked or full
// storage only stops it from outliving the tab, never breaks a page. The rules (add, remove, the
// limit, reading ids from a URL or from storage) are pure functions, tested without a browser.
import { useSyncExternalStore } from "react"

/** The most listings one comparison holds: three columns still fit a laptop screen. */
export const COMPARE_LIMIT = 3

/** localStorage key holding the JSON-encoded selection. */
export const COMPARE_STORAGE_KEY = "cs2307.compareSelection"

/** What the tray shows for one picked listing, kept so the tray needs no request of its own. */
export interface ComparedListing {
  /** The listing id (`listing_id`, which the detail and estimate routes accept). */
  id: number
  title: string | null
  /** The asking price as the listing gives it, in tỷ VNĐ; null when not stated. */
  price: string | number | null
}

/** Why an add did or did not change the selection. */
export type CompareAddOutcome = "added" | "already_selected" | "full"

/** The part of the Web Storage interface the selection uses. */
export interface CompareStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/**
 * Reads a listing id from a card payload, a stored value or a URL fragment.
 * @param value - a number or a string of digits (surrounding spaces allowed).
 * @returns the id as a positive safe integer, or null for anything else.
 */
export function toListingId(value: unknown): number | null {
  let number = Number.NaN
  if (typeof value === "number") number = value
  else if (typeof value === "string" && /^\s*\d+\s*$/.test(value)) number = Number(value)
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

/**
 * Adds a listing to the selection unless it is already in it or the selection is full; a full
 * selection is never trimmed to make room, so adding cannot drop an earlier pick.
 * @param selection - the current selection, oldest pick first.
 * @param listing - the listing to add.
 * @param limit - the most listings allowed.
 * @returns the new selection (the same array when unchanged) and what happened.
 */
export function addComparedListing(
  selection: readonly ComparedListing[],
  listing: ComparedListing,
  limit: number = COMPARE_LIMIT,
): { selection: readonly ComparedListing[]; outcome: CompareAddOutcome } {
  if (selection.some((item) => item.id === listing.id)) return { selection, outcome: "already_selected" }
  if (selection.length >= limit) return { selection, outcome: "full" }
  return { selection: [...selection, listing], outcome: "added" }
}

/**
 * Removes a listing from the selection.
 * @param selection - the current selection.
 * @param id - the listing id to remove.
 * @returns the selection without that listing (the same array when it was not there).
 */
export function removeComparedListing(selection: readonly ComparedListing[], id: number): readonly ComparedListing[] {
  return selection.some((item) => item.id === id) ? selection.filter((item) => item.id !== id) : selection
}

/**
 * Whether no further listing can be added.
 * @param selection - the current selection.
 * @param limit - the most listings allowed.
 * @returns true when the selection holds `limit` listings or more.
 */
export function isComparisonFull(selection: readonly ComparedListing[], limit: number = COMPARE_LIMIT): boolean {
  return selection.length >= limit
}

/**
 * Reads the listing ids of a shared comparison link (`/so-sanh?ids=1,2,3`).
 * @param value - the `ids` query value; null or empty when absent.
 * @param limit - the most ids kept.
 * @returns the valid ids in their order, without repeats, at most `limit`; invalid parts are skipped.
 */
export function parseCompareIds(value: string | null | undefined, limit: number = COMPARE_LIMIT): number[] {
  const ids: number[] = []
  if (!value) return ids
  for (const part of value.split(",")) {
    if (ids.length >= limit) break
    const id = toListingId(part)
    if (id !== null && !ids.includes(id)) ids.push(id)
  }
  return ids
}

/**
 * Builds the comparison page link, which carries the ids so a comparison can be shared.
 * @param ids - listing ids in column order.
 * @returns a path such as "/so-sanh?ids=1,2,3".
 */
export function buildComparePath(ids: readonly number[]): string {
  return `/so-sanh?ids=${ids.join(",")}`
}

/**
 * Turns one stored entry back into a ComparedListing.
 * @param value - one element of the stored JSON array.
 * @returns the listing, or null when the entry has no valid id.
 */
function toComparedListing(value: unknown): ComparedListing | null {
  if (!value || typeof value !== "object") return null
  const entry = value as { id?: unknown; title?: unknown; price?: unknown }
  const id = toListingId(entry.id)
  if (id === null) return null
  const title = typeof entry.title === "string" && entry.title.trim() !== "" ? entry.title : null
  const price = typeof entry.price === "number" || typeof entry.price === "string" ? entry.price : null
  return { id, title, price }
}

/**
 * Parses the stored selection, tolerating a damaged or hand-edited value.
 * @param raw - the stored string, or null when nothing is stored.
 * @param limit - the most listings kept.
 * @returns the valid listings in their order, without repeated ids, at most `limit`; [] for bad JSON.
 */
export function parseStoredSelection(raw: string | null, limit: number = COMPARE_LIMIT): ComparedListing[] {
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const selection: ComparedListing[] = []
  for (const entry of parsed) {
    if (selection.length >= limit) break
    const listing = toComparedListing(entry)
    if (listing && !selection.some((item) => item.id === listing.id)) selection.push(listing)
  }
  return selection
}

/**
 * Reads the selection from a storage area without throwing.
 * @param storage - the storage, or null when none is available.
 * @returns the stored selection, or [] when absent, damaged or unreadable.
 */
export function readStoredSelection(storage: CompareStorage | null | undefined): ComparedListing[] {
  try {
    return parseStoredSelection(storage?.getItem(COMPARE_STORAGE_KEY) ?? null)
  } catch {
    return []
  }
}

/**
 * Writes the selection to a storage area without throwing.
 * @param storage - the storage, or null when none is available.
 * @param selection - the selection to keep.
 * @returns true when it was written; false when there is no storage or it refused the write.
 */
export function writeStoredSelection(
  storage: CompareStorage | null | undefined,
  selection: readonly ComparedListing[],
): boolean {
  if (!storage) return false
  try {
    storage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(selection))
    return true
  } catch {
    return false
  }
}

// --- Store shared by every card, the tray and the comparison page -------------------------------

/** The server snapshot, and the selection before anything is picked; one array so React sees no change. */
const EMPTY_SELECTION: readonly ComparedListing[] = []

// null until first read in the browser. Writes update it even when storage refuses them, so the
// pick still works for the rest of the visit in a private window.
let currentSelection: readonly ComparedListing[] | null = null
const listeners = new Set<() => void>()

/**
 * Gets localStorage without throwing: merely reading `window.localStorage` throws when site data is blocked.
 * @returns localStorage, or null on the server or when it is unavailable.
 */
function getBrowserStorage(): CompareStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}

/**
 * The selection as React reads it; the same array until it changes.
 * @returns the current selection.
 */
function getSelectionSnapshot(): readonly ComparedListing[] {
  if (currentSelection === null) {
    const stored = readStoredSelection(getBrowserStorage())
    currentSelection = stored.length > 0 ? stored : EMPTY_SELECTION
  }
  return currentSelection
}

/**
 * Server snapshot: storage does not exist during server rendering, so nothing is selected.
 * @returns the shared empty selection.
 */
function getServerSelectionSnapshot(): readonly ComparedListing[] {
  return EMPTY_SELECTION
}

/**
 * Replaces the selection, stores it and re-renders every subscriber.
 * @param selection - the new selection.
 */
function commitSelection(selection: readonly ComparedListing[]): void {
  currentSelection = selection.length > 0 ? selection : EMPTY_SELECTION
  writeStoredSelection(getBrowserStorage(), currentSelection)
  for (const listener of listeners) listener()
}

/**
 * Subscribes to changes from this tab (direct calls) and from other tabs (the `storage` event).
 * @param onChange - called after every change.
 * @returns a function that removes the subscription.
 */
function subscribeToSelection(onChange: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    // A null key means another tab cleared the whole storage.
    if (event.key !== null && event.key !== COMPARE_STORAGE_KEY) return
    const stored = readStoredSelection(getBrowserStorage())
    currentSelection = stored.length > 0 ? stored : EMPTY_SELECTION
    onChange()
  }
  listeners.add(onChange)
  window.addEventListener("storage", handleStorage)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener("storage", handleStorage)
  }
}

/**
 * The listings picked for comparison, re-rendering the caller whenever the pick changes in any tab.
 * @returns the selection, oldest pick first; empty on the server and during hydration.
 */
export function useCompareSelection(): readonly ComparedListing[] {
  return useSyncExternalStore(subscribeToSelection, getSelectionSnapshot, getServerSelectionSnapshot)
}

/**
 * Adds a listing to the comparison.
 * @param listing - the listing to add.
 * @returns "added", or why nothing changed ("already_selected", "full").
 */
export function addToComparison(listing: ComparedListing): CompareAddOutcome {
  const result = addComparedListing(getSelectionSnapshot(), listing)
  if (result.outcome === "added") commitSelection(result.selection)
  return result.outcome
}

/**
 * Removes a listing from the comparison; nothing happens when it is not in it.
 * @param id - the listing id.
 */
export function removeFromComparison(id: number): void {
  const current = getSelectionSnapshot()
  const next = removeComparedListing(current, id)
  if (next !== current) commitSelection(next)
}

/**
 * Empties the comparison.
 */
export function clearComparison(): void {
  if (getSelectionSnapshot().length > 0) commitSelection(EMPTY_SELECTION)
}
