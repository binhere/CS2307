// Tests for the applied-filters summary shown on the results page and in the advisor's criteria.
// Run with: npm test (node --test, TypeScript sources loaded with --experimental-strip-types).
import assert from "node:assert/strict"
import { test } from "node:test"

const { formatFilterSummary: formatWithAmenities } = await import("./filter-summary.ts")

/** A stand-in for lib/amenities.ts, which `node --test` cannot import through the `@/` alias. */
const AMENITY_OPTIONS = [{ key: "pool", label: "Hồ bơi" }, { key: "gym", label: "Phòng gym" }, { key: "elevator", label: "Thang máy" }]

/** Calls the function under test with the stand-in amenity list. */
const formatFilterSummary = (filters) => formatWithAmenities(filters, AMENITY_OPTIONS)

test("no filters give no phrases", () => {
  assert.deepEqual(formatFilterSummary({}), [])
})

test("a price range names both ends in tỷ", () => {
  assert.deepEqual(formatFilterSummary({ min_price: 5, max_price: 10 }), ["Giá: 5 – 10 tỷ"])
})

test("a missing price maximum reads as unlimited", () => {
  assert.deepEqual(formatFilterSummary({ min_price: 10 }), ["Giá: từ 10 tỷ"])
  assert.deepEqual(formatFilterSummary({ min_price: 1, max_price: 999999 }), ["Giá: từ 1 tỷ"])
})

test("an area range is in square metres", () => {
  assert.deepEqual(formatFilterSummary({ max_area: 80 }), ["Diện tích: đến 80 m²"])
})

test("rooms read as at-least counts and zero is ignored", () => {
  assert.deepEqual(formatFilterSummary({ bedrooms: 2, bathrooms: 1 }), ["2+ phòng ngủ", "1+ phòng tắm"])
  assert.deepEqual(formatFilterSummary({ bedrooms: "0" }), [])
})

test("ward and other text filters are listed, blanks skipped", () => {
  assert.deepEqual(formatFilterSummary({ district: "Phường Bến Thành", furniture: "  " }), ["Khu vực: Phường Bến Thành"])
})

test("amenity flags are joined into one phrase with shared labels", () => {
  assert.deepEqual(formatFilterSummary({ pool: true, gym: true, elevator: false }), ["Tiện ích: Hồ bơi, Phòng gym"])
})
