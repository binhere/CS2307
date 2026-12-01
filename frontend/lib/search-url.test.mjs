// Tests for putting a search into the URL and reading it back: round trips, stable links, and
// edited or junk links that must still open a working search.
// Run with: npm test (node --test, TypeScript sources loaded with --experimental-strip-types).
import assert from "node:assert/strict"
import { test } from "node:test"

const { encodeSearchParams, decodeSearchParams, filtersToFormSnapshot } = await import("./search-url.ts")

const AMENITY_KEYS = ["pool", "gym", "elevator"]

test("a search survives the round trip through the URL", () => {
  const state = {
    query: "căn hộ quận 7",
    filters: { min_price: 2.5, max_price: 6, bedrooms: 2, district: "Phường Tân Hưng,Phường Bến Thành", pool: true, property_type: "Căn hộ" },
    sortOption: "price_asc",
    currentPage: 3,
  }
  const decoded = decodeSearchParams(new URLSearchParams(encodeSearchParams(state)), AMENITY_KEYS)
  assert.deepEqual(decoded, { ...state, hasSearch: true })
})

test("defaults and empty values stay out of the link, and keys are sorted", () => {
  assert.equal(encodeSearchParams({ query: "  ", filters: {}, sortOption: "newest", currentPage: 1 }), "")
  assert.equal(
    encodeSearchParams({ filters: { pool: true, bedrooms: 3, district: "", gym: false } }),
    "bedrooms=3&pool=1",
  )
})

test("an empty link is no search", () => {
  const decoded = decodeSearchParams(new URLSearchParams(""), AMENITY_KEYS)
  assert.deepEqual(decoded, { query: "", filters: {}, sortOption: "newest", currentPage: 1, hasSearch: false })
})

test("unknown, malformed and negative values are dropped", () => {
  const params = new URLSearchParams("min_price=abc&max_price=-1&bedrooms=2.5&sort=drop_table&page=0&utm_source=x&pool=yes&gym=1")
  const decoded = decodeSearchParams(params, AMENITY_KEYS)
  assert.deepEqual(decoded.filters, { gym: true })
  assert.equal(decoded.sortOption, "newest")
  assert.equal(decoded.currentPage, 1)
  assert.equal(decoded.hasSearch, true)
})

test("filters from a link become the filter form's selections", () => {
  const snapshot = filtersToFormSnapshot(
    { district: "Phường Tân Hưng,Phường Bến Thành", min_price: 2.5, bedrooms: 2, legal_status: "Sổ hồng riêng", elevator: true },
    AMENITY_KEYS,
  )
  assert.deepEqual(snapshot.selectedWards, ["Phường Tân Hưng", "Phường Bến Thành"])
  assert.equal(snapshot.minPrice, "2.5")
  assert.equal(snapshot.maxPrice, "")
  assert.equal(snapshot.selectedBedrooms, "2")
  assert.equal(snapshot.propertyType, "Tất cả")
  assert.deepEqual(snapshot.selectedLegalStatus, ["Sổ hồng riêng"])
  assert.deepEqual(snapshot.selectedAmenities, ["elevator"])
})
