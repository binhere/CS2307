// Tests for the search-state snapshot helpers: they round-trip plain objects and never throw,
// even when the storage is missing, full or blocked.
// Run with: npm test (node --test, TypeScript sources loaded with --experimental-strip-types).
import assert from "node:assert/strict"
import { test } from "node:test"

const { readSearchSession, writeSearchSession, clearSearchSession } = await import("./search-session.ts")

/** A Map-backed stand-in for sessionStorage. */
function createFakeStorage() {
  const store = new Map()
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  }
}

const throwingStorage = {
  getItem() {
    throw new Error("blocked")
  },
  setItem() {
    throw new Error("blocked")
  },
  removeItem() {
    throw new Error("blocked")
  },
}

test("a written snapshot reads back unchanged", () => {
  const storage = createFakeStorage()
  const snapshot = { query: "quận 7", filters: { min_price: 2 }, currentPage: 3 }
  writeSearchSession(storage, "home-search", snapshot)
  assert.deepEqual(readSearchSession(storage, "home-search"), snapshot)
})

test("a missing key reads as null", () => {
  assert.equal(readSearchSession(createFakeStorage(), "absent"), null)
})

test("bad JSON and wrong shapes read as null", () => {
  const storage = createFakeStorage()
  storage.setItem("a", "{not json")
  storage.setItem("b", "[1,2]")
  storage.setItem("c", "42")
  storage.setItem("d", "null")
  for (const key of ["a", "b", "c", "d"]) assert.equal(readSearchSession(storage, key), null)
})

test("clearing removes the snapshot", () => {
  const storage = createFakeStorage()
  writeSearchSession(storage, "k", { a: 1 })
  clearSearchSession(storage, "k")
  assert.equal(readSearchSession(storage, "k"), null)
})

test("a throwing or missing storage never throws", () => {
  assert.equal(readSearchSession(throwingStorage, "k"), null)
  assert.doesNotThrow(() => writeSearchSession(throwingStorage, "k", { a: 1 }))
  assert.doesNotThrow(() => clearSearchSession(throwingStorage, "k"))
  assert.equal(readSearchSession(null, "k"), null)
  assert.doesNotThrow(() => writeSearchSession(undefined, "k", {}))
})
