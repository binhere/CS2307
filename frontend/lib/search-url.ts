// Puts a search (keyword, filters, sort, page) into the page URL and reads it back, so a search can
// be shared as a link and carried from the listings page to the AI advisor.
// The amenity keys come in as an argument instead of an import: `node --test` cannot resolve an
// extensionless sibling import, and the project does not allow `.ts` import extensions.

/** A search as the home page holds it; `filters` is the object the listings API receives. */
export interface SearchState {
  query: string
  filters: Record<string, unknown>
  sortOption: string
  currentPage: number
}

/** The sort the listings page starts with; it is left out of the URL. */
export const DEFAULT_SORT = "newest"
/** Every sort the listings page offers. */
export const SORT_OPTIONS = ["newest", "oldest", "price_asc", "price_desc"] as const

const DECIMAL_KEYS = ["min_price", "max_price", "min_area", "max_area"]
const INTEGER_KEYS = ["bedrooms", "bathrooms"]
// Comma-joined Vietnamese values, exactly as the filter form sends them.
const TEXT_KEYS = ["district", "property_type", "legal_status", "furniture", "house_direction", "balcony_direction"]
// Long enough for every ward of the city joined by commas, short enough to refuse junk.
const MAXIMUM_TEXT_LENGTH = 4000

/**
 * Write a search as URL query parameters: `q`, the filter keys the listings API uses, `sort` and
 * `page`. Defaults (no keyword, newest first, page 1) and empty values are left out, and the keys
 * are sorted, so the same search always gives the same link.
 * @param state - the search; `sortOption` and `currentPage` may be omitted (for the advisor link).
 * @returns the query string without the leading "?", or "" for an empty search.
 */
export function encodeSearchParams(state: Partial<SearchState>): string {
  const params = new URLSearchParams()
  const query = state.query?.trim()
  if (query) params.set("q", query)
  const filters = state.filters ?? {}
  for (const key of Object.keys(filters).sort()) {
    const value = filters[key]
    if (value === true) params.set(key, "1")
    else if (typeof value === "number" && Number.isFinite(value)) params.set(key, String(value))
    else if (typeof value === "string" && value !== "") params.set(key, value)
  }
  if (state.sortOption && state.sortOption !== DEFAULT_SORT) params.set("sort", state.sortOption)
  if (state.currentPage && state.currentPage > 1) params.set("page", String(state.currentPage))
  return params.toString()
}

/**
 * Read a search back from URL query parameters. Anything unknown or malformed is dropped, so an
 * edited or truncated link still opens a working search.
 * @param params - the page's query parameters.
 * @param amenityKeys - the amenity flags the listings API accepts (`AMENITIES` keys); a flag is on when its value is "1".
 * @returns the search, and `hasSearch`: true when the link set anything at all.
 */
export function decodeSearchParams(
  params: URLSearchParams,
  amenityKeys: readonly string[],
): SearchState & { hasSearch: boolean } {
  const filters: Record<string, unknown> = {}
  for (const key of DECIMAL_KEYS) {
    const value = Number(params.get(key) ?? "")
    if (params.get(key) && Number.isFinite(value) && value >= 0) filters[key] = value
  }
  for (const key of INTEGER_KEYS) {
    const value = Number(params.get(key) ?? "")
    if (params.get(key) && Number.isInteger(value) && value >= 0) filters[key] = value
  }
  for (const key of TEXT_KEYS) {
    const value = params.get(key)?.trim()
    if (value && value.length <= MAXIMUM_TEXT_LENGTH) filters[key] = value
  }
  for (const key of amenityKeys) {
    if (params.get(key) === "1") filters[key] = true
  }
  const query = (params.get("q") ?? "").trim()
  const sortParameter = params.get("sort") ?? ""
  const sortOption = (SORT_OPTIONS as readonly string[]).includes(sortParameter) ? sortParameter : DEFAULT_SORT
  const pageParameter = Number(params.get("page") ?? "")
  const currentPage = Number.isInteger(pageParameter) && pageParameter >= 1 ? pageParameter : 1
  const hasSearch = query !== "" || Object.keys(filters).length > 0 || sortOption !== DEFAULT_SORT || currentPage > 1
  return { query, filters, sortOption, currentPage, hasSearch }
}

/**
 * Turn applied filters back into the filter form's selections, so a form opened from a link shows
 * what the link applies. The inverse of the form's own filters builder.
 * @param filters - filters as the listings API receives them.
 * @param amenityKeys - the amenity flags (`AMENITIES` keys).
 * @returns the form snapshot: lists for multi-choice groups, text for inputs, "Tất cả" for no type.
 */
export function filtersToFormSnapshot(
  filters: Record<string, unknown>,
  amenityKeys: readonly string[],
): Record<string, string | string[]> {
  const text = (key: string) => (filters[key] === undefined ? "" : String(filters[key]))
  const list = (key: string) => (typeof filters[key] === "string" && filters[key] !== "" ? String(filters[key]).split(",") : [])
  return {
    selectedWards: list("district"),
    minPrice: text("min_price"),
    maxPrice: text("max_price"),
    minArea: text("min_area"),
    maxArea: text("max_area"),
    selectedBedrooms: text("bedrooms"),
    selectedBathrooms: text("bathrooms"),
    propertyType: typeof filters.property_type === "string" && filters.property_type ? filters.property_type : "Tất cả",
    selectedLegalStatus: list("legal_status"),
    selectedFurniture: list("furniture"),
    selectedHouseDirection: list("house_direction"),
    selectedBalconyDirection: list("balcony_direction"),
    selectedAmenities: amenityKeys.filter((key) => filters[key] === true),
  }
}
