// Turns an applied filters object into short Vietnamese phrases, so the advisor panel and
// the results page can show the same "what is applied" chips.
// The amenity list comes in as an argument instead of an import: `node --test` cannot resolve an
// extensionless sibling import, and the project does not allow `.ts` import extensions.

/** Filters as the listing API receives them: numbers, strings and boolean amenity flags. */
export type FilterValues = Record<string, unknown>

/** One amenity filter: its backend flag key and its Vietnamese label (the shape of `AMENITIES`). */
export type AmenityOption = { readonly key: string; readonly label: string }

/** The value the filter form sends as an upper bound when the buyer leaves it open. */
const UNLIMITED_BOUND = 999999

/**
 * Words a numeric range as a buyer would say it: "5 – 10 tỷ", "từ 5 tỷ" or "đến 10 tỷ".
 *
 * @param minimum - the lower bound; 0 or missing means no lower bound
 * @param maximum - the upper bound; missing or `UNLIMITED_BOUND` means no upper bound
 * @param unit - the unit written after the numbers, e.g. "tỷ" or "m²"
 * @returns the phrase, or "" when neither bound is set
 */
function formatRange(minimum: unknown, maximum: unknown, unit: string): string {
  const lower = Number(minimum) || 0
  const upperNumber = Number(maximum) || 0
  const upper = upperNumber === UNLIMITED_BOUND ? 0 : upperNumber
  const format = (value: number) => value.toLocaleString("vi-VN")
  if (lower && upper) return `${format(lower)} – ${format(upper)} ${unit}`
  if (lower) return `từ ${format(lower)} ${unit}`
  if (upper) return `đến ${format(upper)} ${unit}`
  return ""
}

/**
 * Reads a filter value as a trimmed string, so blank values count as unset.
 *
 * @param value - any filter value
 * @returns the trimmed string, or "" when the value is not a string
 */
function readText(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

/**
 * Describes the applied filters for display next to results and in the advisor's criteria.
 *
 * @param filters - the filters object sent to the listings API; may be empty
 * @param amenityOptions - the amenity filters to name (pass `AMENITIES` from lib/amenities.ts)
 * @returns one Vietnamese phrase per filter group in use, in display order; empty when none
 */
export function formatFilterSummary(filters: FilterValues, amenityOptions: readonly AmenityOption[]): string[] {
  const summary: string[] = []

  const priceRange = formatRange(filters.min_price, filters.max_price, "tỷ")
  if (priceRange) summary.push(`Giá: ${priceRange}`)

  const areaRange = formatRange(filters.min_area, filters.max_area, "m²")
  if (areaRange) summary.push(`Diện tích: ${areaRange}`)

  if (filters.bedrooms && String(filters.bedrooms) !== "0") {
    summary.push(`${filters.bedrooms}+ phòng ngủ`)
  }
  if (filters.bathrooms && String(filters.bathrooms) !== "0") {
    summary.push(`${filters.bathrooms}+ phòng tắm`)
  }

  const textGroups: [string, string][] = [
    ["district", "Khu vực"],
    ["property_type", "Loại BĐS"],
    ["legal_status", "Pháp lý"],
    ["furniture", "Nội thất"],
    ["house_direction", "Hướng nhà"],
    ["balcony_direction", "Hướng ban công"],
  ]
  for (const [key, label] of textGroups) {
    const text = readText(filters[key])
    if (text !== "") summary.push(`${label}: ${filters[key]}`)
  }

  // Amenities are applied as individual boolean flags named by their backend key.
  const amenities = amenityOptions.filter(({ key }) => filters[key]).map(({ label }) => label)
  if (amenities.length > 0) summary.push(`Tiện ích: ${amenities.join(", ")}`)

  return summary
}
