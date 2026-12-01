"use client"

import { useState, useCallback, useMemo, useEffect, useLayoutEffect, useRef } from "react"
import Link from "next/link"
import { ArrowRight, Sparkles } from "lucide-react"
import { Header } from "@/components/header"
import { SearchBar } from "@/components/search-bar"
import { SidebarFilter } from "@/components/SidebarFilter"
import { PropertyListings } from "@/components/property-listings"
import { Footer } from "@/components/footer"
import { FilterDrawer } from "@/components/filter-drawer"
import { AMENITIES } from "@/lib/amenities"
import { clearSearchSession, readSearchSession, writeSearchSession } from "@/lib/search-session"
import { decodeSearchParams, encodeSearchParams, filtersToFormSnapshot } from "@/lib/search-url"

const SEARCH_SESSION_KEY = "home-search"
/** sessionStorage key of the home page scroll position, restored after returning from a listing. */
const SCROLL_SESSION_KEY = "home-search-scroll"
const FILTER_FORM_SESSION_KEY = "home-filter-form"
const FILTER_TITLE_ID = "home-filter-title"
const AMENITY_KEYS = AMENITIES.map(({ key }) => key)
const VALUE_FILTER_KEYS = ["district", "bedrooms", "bathrooms", "legal_status", "furniture", "house_direction", "balcony_direction"]

// Counts filter groups the user changed, for the badge on the mobile filter button.
function countActiveFilters(filters: Record<string, unknown>) {
  const has = (key: string) => filters[key] !== undefined && filters[key] !== ""
  const groups = [
    has("property_type"),
    has("min_price") || has("max_price"),
    has("min_area") || has("max_area"),
    // Amenities are sent as individual boolean flags.
    Object.values(filters).some((value) => value === true),
    ...VALUE_FILTER_KEYS.map(has),
  ]
  return groups.filter(Boolean).length
}

/**
 * The home page: hero search, filter column and the results list. The search (keyword, filters,
 * sort, page) lives in the URL, so it can be shared as a link and Back from a listing restores it;
 * sessionStorage keeps it too, for the plain "/" links in the header.
 *
 * @returns the page.
 */
export default function RealEstatePage() {
  const [filters, setFilters] = useState<Record<string, unknown>>({})
  const [query, setQuery] = useState("")
  const [sortOption, setSortOption] = useState("newest")
  const [currentPage, setCurrentPage] = useState(1)
  const [filtersOpen, setFiltersOpen] = useState(false)
  // Results render only after the saved state is read, so the first request already carries it.
  const [hasRestoredSearch, setHasRestoredSearch] = useState(false)
  // Bumping this remounts the filter form empty after "Xóa bộ lọc".
  const [filterFormVersion, setFilterFormVersion] = useState(0)

  useEffect(() => {
    // A link's search wins over the one kept from earlier in this tab.
    const fromLink = decodeSearchParams(new URLSearchParams(window.location.search), AMENITY_KEYS)
    if (fromLink.hasSearch) {
      setQuery(fromLink.query)
      setFilters(fromLink.filters)
      setSortOption(fromLink.sortOption)
      setCurrentPage(fromLink.currentPage)
      // The filter form restores its own selections from storage: hand it the link's filters and remount it.
      writeSearchSession(window.sessionStorage, FILTER_FORM_SESSION_KEY, filtersToFormSnapshot(fromLink.filters, AMENITY_KEYS))
      setFilterFormVersion((version) => version + 1)
    } else {
      const saved = readSearchSession(window.sessionStorage, SEARCH_SESSION_KEY)
      if (saved) {
        if (typeof saved.query === "string") setQuery(saved.query)
        if (saved.filters && typeof saved.filters === "object" && !Array.isArray(saved.filters)) {
          setFilters(saved.filters as Record<string, unknown>)
        }
        if (typeof saved.sortOption === "string") setSortOption(saved.sortOption)
        if (typeof saved.currentPage === "number" && saved.currentPage >= 1) setCurrentPage(saved.currentPage)
      }
    }
    setHasRestoredSearch(true)
  }, [])

  // Where the buyer had scrolled to: saved when the page unmounts (opening a listing), restored once
  // the results have rendered, because the restored list is empty and short until its fetch returns.
  // A layout effect, so the cleanup saves the position before the router scrolls the next page to the top.
  const lastScrollRef = useRef(0)
  const pendingScrollRef = useRef(0)

  useLayoutEffect(() => {
    const savedScroll = readSearchSession(window.sessionStorage, SCROLL_SESSION_KEY)
    // Only a positive value replaces the pending one: StrictMode's extra cleanup on mount saves 0 first.
    if (savedScroll && typeof savedScroll.scrollY === "number" && savedScroll.scrollY > 0) {
      pendingScrollRef.current = savedScroll.scrollY
    }
    const handleScroll = () => {
      lastScrollRef.current = window.scrollY
    }
    window.addEventListener("scroll", handleScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", handleScroll)
      writeSearchSession(window.sessionStorage, SCROLL_SESSION_KEY, { scrollY: lastScrollRef.current })
    }
  }, [])

  /** Scrolls back to the saved position once, after the first restored results render. */
  const handleResultsShown = useCallback(() => {
    if (pendingScrollRef.current <= 0) return
    window.scrollTo({ top: pendingScrollRef.current, behavior: "auto" })
    pendingScrollRef.current = 0
  }, [])

  useEffect(() => {
    if (!hasRestoredSearch) return
    writeSearchSession(window.sessionStorage, SEARCH_SESSION_KEY, { query, filters, sortOption, currentPage })
    // Replace, not push: changing a filter must not add a Back step.
    const search = encodeSearchParams({ query, filters, sortOption, currentPage })
    const url = search ? `${window.location.pathname}?${search}` : window.location.pathname
    if (url !== window.location.pathname + window.location.search) window.history.replaceState(null, "", url)
  }, [hasRestoredSearch, query, filters, sortOption, currentPage])

  // The advisor link carries the keyword and filters, so the assistant starts from this search.
  const advisorSearch = encodeSearchParams({ query, filters })

  // Keyword and sidebar filters are independent, so applying one never drops the other.
  const activeFilters = useMemo(() => (query ? { ...filters, query } : filters), [filters, query])

  const handleApplyFilters = useCallback((next: Record<string, unknown>) => {
    setFilters(next)
    setCurrentPage(1)
  }, [])

  const handleSearch = useCallback((next: string) => {
    setQuery(next)
    setCurrentPage(1)
  }, [])

  const handleClearFilters = useCallback(() => {
    setFilters({})
    setCurrentPage(1)
    clearSearchSession(window.sessionStorage, FILTER_FORM_SESSION_KEY)
    setFilterFormVersion((version) => version + 1)
  }, [])

  /** Clears the keyword and every filter: what the results' criteria row shows. */
  const handleClearAll = useCallback(() => {
    handleClearFilters()
    setQuery("")
  }, [handleClearFilters])

  const handleCloseFilters = useCallback(() => setFiltersOpen(false), [])

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="sticky top-0 z-40 w-full">
        <Header />
      </header>

      <section className="relative overflow-hidden bg-secondary text-foreground">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 text-primary opacity-[0.08] [background-image:radial-gradient(circle_at_1px_1px,currentColor_1px,transparent_0)] [background-size:22px_22px]"
        />
        <div className="container relative mx-auto px-4 py-8 md:py-10">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-balance">
              Tìm ngôi nhà phù hợp tại TP. Hồ Chí Minh
            </h1>
            <p className="mt-2 text-sm md:text-base text-muted-foreground">
              Lọc theo ngân sách, khu vực và tiện ích — hoặc để trợ lý AI tư vấn theo nhu cầu của bạn.
            </p>
            <div className="mt-5 text-left">
              <SearchBar query={query} onSearch={handleSearch} />
            </div>
            <Link
              href={advisorSearch ? `/tim-kiem-chuyen-sau?${advisorSearch}` : "/tim-kiem-chuyen-sau"}
              className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              <Sparkles className="h-4 w-4" />
              {advisorSearch ? "Hỏi trợ lý AI theo các tiêu chí này" : "Chưa rõ nhu cầu? Hỏi trợ lý AI"}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <main id="main-content" className="flex-1 container mx-auto px-4 py-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)]">
          {/* The filter column comes first in the DOM, so keyboard users get a way past its ~20 stops
              (WCAG 2.4.1); fixed while focused so it never takes a grid cell. Phones hide the column. */}
          <a
            href="#ket-qua"
            className="sr-only max-lg:hidden focus:not-sr-only focus:fixed focus:left-4 focus:top-20 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-lg focus:outline-2 focus:outline-ring"
          >
            Bỏ qua bộ lọc, xem kết quả
          </a>
          {/* A single filter instance: a drawer on mobile, a sticky column on desktop. */}
          <FilterDrawer
            isOpen={filtersOpen}
            onClose={handleCloseFilters}
            titleId={FILTER_TITLE_ID}
            desktopClassName="lg:sticky lg:top-20 lg:h-[calc(100vh-6rem-var(--compare-tray-height,0px))] lg:self-start"
          >
            <SidebarFilter
              key={filterFormVersion}
              onApplyFilters={handleApplyFilters}
              onClose={handleCloseFilters}
              titleId={FILTER_TITLE_ID}
              persistenceKey={FILTER_FORM_SESSION_KEY}
            />
          </FilterDrawer>

          <section id="ket-qua" tabIndex={-1} className="min-w-0 focus:outline-none">
            {hasRestoredSearch && (
              <PropertyListings
                activeFilters={activeFilters}
                appliedFilters={filters}
                sortOption={sortOption}
                onSortChange={(value) => {
                  setSortOption(value)
                  setCurrentPage(1)
                }}
                currentPage={currentPage}
                onPageChange={setCurrentPage}
                searchQuery={query}
                onClearSearch={() => handleSearch("")}
                onClearFilters={handleClearFilters}
                onClearAll={handleClearAll}
                onResultsShown={handleResultsShown}
                activeFilterCount={countActiveFilters(filters)}
                onOpenFilters={() => setFiltersOpen(true)}
              />
            )}
          </section>
        </div>
      </main>

      <Footer />
    </div>
  )
}
