// Numbers behind the comparison table (/so-sanh): price per m² from a listing's price and area,
// and which column holds the best value of a row, so the page can mark it with text, not colour alone.

/** Which end of a row is best: the lowest value (price per m²) or the highest (area). */
export type BestDirection = "lowest" | "highest"

/**
 * Reads a numeric listing field the way the display helpers in format.ts do, so the marked best
 * value is always the one shown.
 * @param value - a number, a numeric string such as "7.85", or a missing value.
 * @returns the finite number, or null when the value is missing or not numeric.
 */
export function toFiniteNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null
  const number = typeof value === "number" ? value : Number.parseFloat(value)
  return Number.isFinite(number) ? number : null
}

/**
 * Computes the price per square metre shown in the "Đơn giá" row.
 * @param price - asking price in tỷ VNĐ (number or numeric string); null when not stated.
 * @param area - floor area in m²; null when unknown.
 * @returns million VNĐ per m², or null when the price or a positive area is missing.
 */
export function computePricePerSquareMetre(
  price: string | number | null | undefined,
  area: number | null | undefined,
): number | null {
  const billions = toFiniteNumber(price)
  if (billions === null || area === null || area === undefined || !(area > 0)) return null
  return (billions * 1000) / area
}

/**
 * Finds the columns holding a row's best value. Ties are all best; nothing is marked when fewer than
 * two columns have a value or when every known value is the same, since then there is no winner.
 * @param values - one value per column, in column order; null or undefined when unknown.
 * @param direction - "lowest" or "highest".
 * @returns the indexes of the best columns, in column order; [] when there is no winner.
 */
export function pickBestIndexes(
  values: readonly (number | null | undefined)[],
  direction: BestDirection,
): number[] {
  const known: { value: number; index: number }[] = []
  values.forEach((value, index) => {
    if (typeof value === "number" && Number.isFinite(value)) known.push({ value, index })
  })
  if (known.length < 2) return []
  const numbers = known.map((entry) => entry.value)
  const bestValue = direction === "lowest" ? Math.min(...numbers) : Math.max(...numbers)
  if (numbers.every((number) => number === bestValue)) return []
  return known.filter((entry) => entry.value === bestValue).map((entry) => entry.index)
}
