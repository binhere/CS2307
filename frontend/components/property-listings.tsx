"use client"

import { useEffect, useId, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, SearchX, SlidersHorizontal, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { PropertyCard } from "@/components/property-card"
import { fetchJson, isAbortError, type ApiEnvelope } from "@/lib/http"
import { cn, getPreferredScrollBehavior } from "@/lib/utils"
import { AMENITIES } from "@/lib/amenities"
import { formatFilterSummary } from "@/lib/filter-summary"

interface Property {
  id: string
  title: string
  price_range: string
  area: number | null
  address: string
  description: string
  images: string[]
  listing_type: string
  bedrooms: number | null
  bathrooms: number | null
  posted_date: string
}

/** Body of GET /api/properties: one page of listings plus paging totals. */
interface ListingsResponse extends ApiEnvelope<{ properties?: Property[]; total?: number; num_pages?: number }> {
  total?: number
}

interface PropertyListingsProps {
  /** Everything sent to the listings API: the sidebar filters plus the keyword. */
  activeFilters?: Record<string, unknown>
  /** The sidebar filters alone (no keyword), used for the applied-criteria chips. */
  appliedFilters?: Record<string, unknown>
  sortOption?: string
  onSortChange?: (value: string) => void
  currentPage?: number
  onPageChange?: (page: number) => void
  searchQuery?: string
  onClearSearch?: () => void
  /** Removes every sidebar filter; the empty state's "Xóa bộ lọc" shows only when filters are applied. */
  onClearFilters?: () => void
  /** Removes the keyword and every filter: the criteria row's "Xóa tất cả" clears all it shows. */
  onClearAll?: () => void
  /** Called each time a non-empty page of results has rendered, e.g. to restore the scroll position. */
  onResultsShown?: () => void
  activeFilterCount?: number
  onOpenFilters?: () => void
}

const SKELETON_COUNT = 6
// Divisible by 1, 2 and 3 columns so the last row of the responsive grid stays full.
const PAGE_SIZE = 12

const SORT_PARAMS: Record<string, { sort_by: string; sort_order: string }> = {
  newest: { sort_by: "newest", sort_order: "desc" },
  oldest: { sort_by: "oldest", sort_order: "asc" },
  price_asc: { sort_by: "price_asc", sort_order: "asc" },
  price_desc: { sort_by: "price_desc", sort_order: "desc" },
}

function PropertyCardSkeleton() {
  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden animate-pulse">
      <div className="flex flex-col">
        <div className="aspect-[4/3] w-full bg-muted" />
        <div className="flex-1 p-4 flex flex-col space-y-3">
          <div className="h-5 bg-muted rounded w-4/5" />
          <div className="h-6 bg-muted rounded w-2/5" />
          <div className="h-4 bg-muted rounded w-3/4" />
          <div className="mt-auto h-4 bg-muted rounded w-1/3" />
        </div>
      </div>
    </div>
  )
}

// Page numbers with a sliding window of 5 and ellipses towards the first/last page.
function getPageNumbers(page: number, totalPages: number) {
  const pages: (number | string)[] = []
  const maxVisible = 5

  if (totalPages <= maxVisible) {
    for (let i = 1; i <= totalPages; i++) pages.push(i)
    return pages
  }

  let start = Math.max(1, page - Math.floor(maxVisible / 2))
  const end = Math.min(totalPages, start + maxVisible - 1)
  if (end === totalPages) start = Math.max(1, end - maxVisible + 1)

  if (start > 1) {
    pages.push(1)
    if (start > 2) pages.push("...")
  }
  for (let i = start; i <= end; i++) pages.push(i)
  if (end < totalPages) {
    if (end < totalPages - 1) pages.push("...")
    pages.push(totalPages)
  }
  return pages
}

/**
 * The results column: heading with count, applied criteria, sort, listing grid and pagination.
 *
 * @param props - see PropertyListingsProps; page, sort and filters are owned by the parent.
 * @returns the results section for the home page.
 */
export function PropertyListings({
  activeFilters = {},
  appliedFilters = {},
  sortOption = "newest",
  onSortChange = () => {},
  currentPage = 1,
  onPageChange = () => {},
  searchQuery,
  onClearSearch,
  onClearFilters,
  onClearAll,
  onResultsShown,
  activeFilterCount = 0,
  onOpenFilters,
}: PropertyListingsProps) {
  const [properties, setProperties] = useState<Property[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [totalCount, setTotalCount] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const topRef = useRef<HTMLDivElement>(null)
  const isFirstLoad = useRef(true)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  // Set by a page change so the heading takes focus once the new page has loaded.
  const shouldFocusHeading = useRef(false)
  const [retryCount, setRetryCount] = useState(0)

  const filterSummary = formatFilterSummary(appliedFilters, AMENITIES)
  const hasFilters = filterSummary.length > 0
  const hasCriteria = Boolean(searchQuery) || hasFilters

  // Lets the page put the buyer back where they were once the restored results have a height.
  useEffect(() => {
    if (!loading && properties.length > 0) onResultsShown?.()
  }, [loading, properties, onResultsShown])

  useEffect(() => {
    const controller = new AbortController()

    const fetchProperties = async () => {
      try {
        setLoading(true)
        setError(null)

        const searchParams = new URLSearchParams()
        searchParams.append("page", currentPage.toString())
        searchParams.append("limit", String(PAGE_SIZE))
        const sort = SORT_PARAMS[sortOption]
        if (sort) {
          searchParams.append("sort_by", sort.sort_by)
          searchParams.append("sort_order", sort.sort_order)
        }
        Object.entries(activeFilters).forEach(([key, value]) => {
          if (value !== null && value !== undefined && value !== "") {
            searchParams.append(key, String(value))
          }
        })
        // Encode spaces as %20 rather than "+" for the backend's query parser.
        const queryString = searchParams.toString().replace(/\+/g, "%20")

        const data = await fetchJson<ListingsResponse>(`/api/properties?${queryString}`, {
          signal: controller.signal,
        })
        const fetchedProperties = data?.data?.properties || []
        const total = data?.data?.total || data?.total || fetchedProperties.length

        setProperties(fetchedProperties)
        setTotalCount(total)
        setTotalPages(data?.data?.num_pages || 1)

        // Bring the top of the results into view after paging/filtering, but not on first paint.
        if (!isFirstLoad.current) {
          topRef.current?.scrollIntoView({ behavior: getPreferredScrollBehavior(), block: "start" })
        }
        if (shouldFocusHeading.current) {
          headingRef.current?.focus({ preventScroll: true })
          shouldFocusHeading.current = false
        }
        isFirstLoad.current = false
      } catch (err) {
        if (isAbortError(err)) return
        console.error("Failed to fetch properties", err)
        setError(err instanceof Error ? err.message : "Failed to fetch properties")
        setProperties([])
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    fetchProperties()
    return () => controller.abort()
  }, [currentPage, activeFilters, sortOption, retryCount])

  const handlePageChange = (page: number) => {
    if (page < 1 || page > totalPages || page === currentPage) return
    shouldFocusHeading.current = true
    onPageChange(page)
  }

  const statusMessage = loading
    ? "Đang tải kết quả…"
    : error
      ? ""
      : properties.length > 0
        ? `Tìm thấy ${totalCount.toLocaleString("vi-VN")} tin`
        : "Không có tin phù hợp"

  return (
    <div ref={topRef} className="scroll-mt-24">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
            className="text-lg font-bold text-foreground outline-none"
          >
            {hasCriteria ? "Kết quả tìm kiếm" : "Tin đăng tại TP.HCM"}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {loading ? "Đang tải…" : `${totalCount.toLocaleString("vi-VN")} kết quả`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onOpenFilters && (
            <Button variant="outline" className="h-10 lg:hidden" onClick={onOpenFilters}>
              <SlidersHorizontal className="h-4 w-4" />
              Bộ lọc
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{activeFilterCount}</span>
              )}
            </Button>
          )}
          <Select value={sortOption} onValueChange={onSortChange}>
            <SelectTrigger className="h-10 w-[170px] bg-card" aria-label="Sắp xếp">
              <SelectValue placeholder="Sắp xếp theo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Tin mới nhất</SelectItem>
              <SelectItem value="oldest">Tin cũ nhất</SelectItem>
              <SelectItem value="price_asc">Giá thấp đến cao</SelectItem>
              <SelectItem value="price_desc">Giá cao đến thấp</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <p role="status" className="sr-only">
        {statusMessage}
      </p>

      {hasCriteria && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          {searchQuery && (
            <>
              <span className="text-muted-foreground">Từ khóa:</span>
              <button
                type="button"
                onClick={onClearSearch}
                className="flex items-center gap-1 rounded-full bg-secondary px-3 py-1 font-medium text-secondary-foreground hover:bg-secondary/80"
                aria-label={`Bỏ từ khóa ${searchQuery}`}
              >
                “{searchQuery}”
                <X className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          {filterSummary.map((summary) => (
            <span key={summary} className="rounded-full bg-muted px-3 py-1 text-foreground">
              {summary}
            </span>
          ))}
          {onClearAll && (
            <Button type="button" variant="ghost" size="sm" className="h-8 text-primary" onClick={onClearAll}>
              Xóa tất cả
            </Button>
          )}
        </div>
      )}

      {error && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4 text-sm text-destructive">
          <span>Không tải được danh sách tin. Vui lòng thử lại.</span>
          <Button type="button" variant="outline" size="sm" onClick={() => setRetryCount((count) => count + 1)}>
            Thử lại
          </Button>
        </div>
      )}

      {loading && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: SKELETON_COUNT }).map((_, i) => (
            <PropertyCardSkeleton key={i} />
          ))}
        </div>
      )}

      {!loading && properties.length === 0 && !error && (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <SearchX className="h-10 w-10 text-muted-foreground" />
          <p className="mt-3 font-semibold text-foreground">Không có tin phù hợp</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Thử nới rộng khoảng giá, diện tích hoặc bỏ bớt tiêu chí lọc.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {searchQuery && onClearSearch && (
              <Button type="button" variant="outline" onClick={onClearSearch}>
                Bỏ từ khóa “{searchQuery}”
              </Button>
            )}
            {hasFilters && onClearFilters && (
              <Button type="button" variant="outline" onClick={onClearFilters}>
                Xóa bộ lọc
              </Button>
            )}
          </div>
        </div>
      )}

      {!loading && properties.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {properties.map((property) => (
            <PropertyCard key={property.id} property={property} variant="compact" />
          ))}
        </div>
      )}

      {!loading && properties.length > 0 && totalPages > 1 && (
        // Below 640 px the numbered buttons (about 380 px wide) would overflow a 320 px screen
        // (WCAG 1.4.10), so phones get previous, "Trang X / Y" and next.
        <nav className="mt-8 flex items-center justify-center gap-1" aria-label="Phân trang">
          <Button
            variant="outline"
            size="icon"
            className="h-10 w-10"
            disabled={currentPage === 1}
            onClick={() => handlePageChange(currentPage - 1)}
            aria-label="Trang trước"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>

          {getPageNumbers(currentPage, totalPages).map((page, idx) =>
            page === "..." ? (
              <span key={`ellipsis-${idx}`} className="hidden px-2 text-muted-foreground sm:inline">
                …
              </span>
            ) : (
              <Button
                key={page}
                variant={currentPage === page ? "default" : "outline"}
                className={cn("hidden h-10 w-10 sm:inline-flex", currentPage !== page && "bg-card")}
                aria-label={`Trang ${page}`}
                aria-current={currentPage === page ? "page" : undefined}
                onClick={() => handlePageChange(page as number)}
              >
                {page}
              </Button>
            ),
          )}

          <span className="px-3 text-sm text-foreground sm:hidden" aria-current="page">
            Trang {currentPage} / {totalPages}
          </span>

          <Button
            variant="outline"
            size="icon"
            className="h-10 w-10"
            disabled={currentPage === totalPages}
            onClick={() => handlePageChange(currentPage + 1)}
            aria-label="Trang sau"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </nav>
      )}
    </div>
  )
}
