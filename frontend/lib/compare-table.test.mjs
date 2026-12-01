// Tests for the comparison table's numbers: price per m² and which column holds a row's best value.
// Run with: npm test (node --test, TypeScript sources loaded with --experimental-strip-types).
import assert from "node:assert/strict"
import { test } from "node:test"

const { computePricePerSquareMetre, pickBestIndexes, toFiniteNumber } = await import("./compare-table.ts")

test("price per m² is million VNĐ per m² from a price in tỷ", () => {
  assert.equal(computePricePerSquareMetre(7.85, 80), 98.125)
  assert.equal(computePricePerSquareMetre("5", 100), 50)
})

test("price per m² is unknown without a price or a positive area", () => {
  assert.equal(computePricePerSquareMetre(null, 80), null)
  assert.equal(computePricePerSquareMetre("Thỏa thuận", 80), null)
  assert.equal(computePricePerSquareMetre(5, null), null)
  assert.equal(computePricePerSquareMetre(5, 0), null)
  assert.equal(computePricePerSquareMetre(5, -10), null)
})

test("numeric fields read like the display helpers", () => {
  assert.equal(toFiniteNumber("7.85"), 7.85)
  assert.equal(toFiniteNumber(3), 3)
  assert.equal(toFiniteNumber(""), null)
  assert.equal(toFiniteNumber(undefined), null)
  assert.equal(toFiniteNumber(Number.POSITIVE_INFINITY), null)
})

test("the lowest value wins a lowest row", () => {
  assert.deepEqual(pickBestIndexes([98.1, 62.5, 120], "lowest"), [1])
})

test("the highest value wins a highest row", () => {
  assert.deepEqual(pickBestIndexes([80, 120, 95], "highest"), [1])
})

test("ties for best are all marked", () => {
  assert.deepEqual(pickBestIndexes([60, 80, 60], "lowest"), [0, 2])
})

test("unknown values are skipped but keep their column index", () => {
  assert.deepEqual(pickBestIndexes([null, 90, undefined, 70], "highest"), [1])
  assert.deepEqual(pickBestIndexes([Number.NaN, 90, 70], "lowest"), [2])
})

test("no winner when fewer than two values are known", () => {
  assert.deepEqual(pickBestIndexes([], "lowest"), [])
  assert.deepEqual(pickBestIndexes([50], "lowest"), [])
  assert.deepEqual(pickBestIndexes([null, 50, null], "highest"), [])
})

test("no winner when every known value is the same", () => {
  assert.deepEqual(pickBestIndexes([75, 75, null], "highest"), [])
})
