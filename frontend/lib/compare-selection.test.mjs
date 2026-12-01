// Tests for the compare selection rules: adding never drops an earlier pick, the limit holds,
// ids from a shared link or from storage are read defensively, and storage failures never throw.
// Run with: npm test (node --test, TypeScript sources loaded with --experimental-strip-types).
import assert from "node:assert/strict"
import { test } from "node:test"

const {
  COMPARE_LIMIT,
  COMPARE_STORAGE_KEY,
  addComparedListing,
  buildComparePath,
  isComparisonFull,
  parseCompareIds,
  parseStoredSelection,
  readStoredSelection,
  removeComparedListing,
  toListingId,
  writeStoredSelection,
} = await import("./compare-selection.ts")

/**
 * Builds a picked listing for the tests.
 * @param id - listing id.
 * @returns a ComparedListing with a title and price derived from the id.
 */
function listing(id) {
  return { id, title: `Tin ${id}`, price: id / 10 }
}

/** A Map-backed stand-in for localStorage. */
function createFakeStorage() {
  const store = new Map()
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => void store.set(key, value),
  }
}

const throwingStorage = {
  getItem() {
    throw new Error("blocked")
  },
  setItem() {
    throw new Error("quota exceeded")
  },
}

test("the limit is three listings", () => {
  assert.equal(COMPARE_LIMIT, 3)
})

test("adding appends a new listing after the earlier picks", () => {
  const first = addComparedListing([], listing(1))
  assert.equal(first.outcome, "added")
  const second = addComparedListing(first.selection, listing(2))
  assert.equal(second.outcome, "added")
  assert.deepEqual(second.selection.map((item) => item.id), [1, 2])
})

test("adding a listing already picked changes nothing", () => {
  const selection = [listing(1)]
  const result = addComparedListing(selection, { id: 1, title: "Khác", price: 9 })
  assert.equal(result.outcome, "already_selected")
  assert.equal(result.selection, selection)
})

test("a full selection refuses a fourth listing and keeps every earlier pick", () => {
  const selection = [listing(1), listing(2), listing(3)]
  assert.equal(isComparisonFull(selection), true)
  const result = addComparedListing(selection, listing(4))
  assert.equal(result.outcome, "full")
  assert.equal(result.selection, selection)
  assert.deepEqual(result.selection.map((item) => item.id), [1, 2, 3])
})

test("a custom limit is respected", () => {
  assert.equal(addComparedListing([listing(1)], listing(2), 1).outcome, "full")
  assert.equal(isComparisonFull([listing(1)], 2), false)
})

test("removing drops only that listing; an absent id returns the same array", () => {
  const selection = [listing(1), listing(2), listing(3)]
  assert.deepEqual(removeComparedListing(selection, 2).map((item) => item.id), [1, 3])
  assert.equal(removeComparedListing(selection, 99), selection)
  assert.equal(isComparisonFull(removeComparedListing(selection, 1)), false)
})

test("listing ids must be positive whole numbers", () => {
  assert.equal(toListingId(44961905), 44961905)
  assert.equal(toListingId(" 42 "), 42)
  for (const value of [0, -3, 1.5, Number.NaN, "", "abc", "12a", "1e3", null, undefined, {}, 2 ** 60]) {
    assert.equal(toListingId(value), null, `value ${String(value)}`)
  }
})

test("ids from the URL keep their order and drop repeats and junk", () => {
  assert.deepEqual(parseCompareIds("44961905,45693150"), [44961905, 45693150])
  assert.deepEqual(parseCompareIds(" 3 , x, 1,3,,-2, 2.5 ,2"), [3, 1, 2])
})

test("ids from the URL stop at the limit", () => {
  assert.deepEqual(parseCompareIds("1,2,3,4,5"), [1, 2, 3])
  assert.deepEqual(parseCompareIds("1,2,3", 2), [1, 2])
})

test("an absent or empty ids value means no listings", () => {
  for (const value of [null, undefined, "", ",,"]) assert.deepEqual(parseCompareIds(value), [])
})

test("the compare link carries the ids and reads back the same", () => {
  const path = buildComparePath([5, 7, 9])
  assert.equal(path, "/so-sanh?ids=5,7,9")
  const ids = new URL(path, "http://localhost").searchParams.get("ids")
  assert.deepEqual(parseCompareIds(ids), [5, 7, 9])
})

test("a stored selection reads back unchanged", () => {
  const storage = createFakeStorage()
  const selection = [listing(1), { id: 2, title: null, price: null }, { id: 3, title: "Nhà", price: "7.85" }]
  assert.equal(writeStoredSelection(storage, selection), true)
  assert.deepEqual(readStoredSelection(storage), selection)
})

test("a damaged stored value reads as an empty or cleaned selection", () => {
  for (const raw of [null, "", "{not json", "42", '{"id":1}', "null"]) assert.deepEqual(parseStoredSelection(raw), [])
  const raw = JSON.stringify([
    { id: 1, title: "A", price: 2 },
    { id: "x" },
    { id: 1, title: "repeat" },
    { id: "4", title: "   ", price: true },
    { id: 5 },
    { id: 6 },
  ])
  assert.deepEqual(parseStoredSelection(raw), [
    { id: 1, title: "A", price: 2 },
    { id: 4, title: null, price: null },
    { id: 5, title: null, price: null },
  ])
})

test("a throwing or missing storage never throws", () => {
  assert.deepEqual(readStoredSelection(throwingStorage), [])
  assert.deepEqual(readStoredSelection(null), [])
  assert.equal(writeStoredSelection(throwingStorage, [listing(1)]), false)
  assert.equal(writeStoredSelection(undefined, [listing(1)]), false)
})

test("the selection is stored under its own key", () => {
  const storage = createFakeStorage()
  writeStoredSelection(storage, [listing(8)])
  assert.ok(storage.getItem(COMPARE_STORAGE_KEY).includes('"id":8'))
})

test("the shared store adds, refuses when full, removes and clears, writing through to storage", async () => {
  const storage = createFakeStorage()
  // The store reads window.localStorage lazily, so a stand-in window set before the first call is used.
  globalThis.window = { localStorage: storage, addEventListener() {}, removeEventListener() {} }
  try {
    const { addToComparison, removeFromComparison, clearComparison } = await import("./compare-selection.ts")
    assert.equal(addToComparison(listing(1)), "added")
    assert.equal(addToComparison(listing(1)), "already_selected")
    assert.equal(addToComparison(listing(2)), "added")
    assert.equal(addToComparison(listing(3)), "added")
    assert.equal(addToComparison(listing(4)), "full")
    assert.deepEqual(readStoredSelection(storage).map((item) => item.id), [1, 2, 3])
    removeFromComparison(2)
    assert.deepEqual(readStoredSelection(storage).map((item) => item.id), [1, 3])
    clearComparison()
    assert.deepEqual(readStoredSelection(storage), [])
  } finally {
    delete globalThis.window
  }
})
