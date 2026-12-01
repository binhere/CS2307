"use client"

import { useCallback, useEffect, useState } from "react"
import { Header } from "@/components/header"
import { FilterDrawer } from "@/components/filter-drawer"
import { SidebarFilter } from "@/components/SidebarFilter"
import { AIChat } from "@/components/ai-chat"
import { AMENITIES } from "@/lib/amenities"
import { formatFilterSummary } from "@/lib/filter-summary"
import { readSearchSession, writeSearchSession } from "@/lib/search-session"
import { decodeSearchParams, filtersToFormSnapshot } from "@/lib/search-url"

const CRITERIA_SESSION_KEY = "advisor-criteria"
const FILTER_FORM_SESSION_KEY = "advisor-filter-form"
const FILTER_TITLE_ID = "advisor-filter-title"
const AMENITY_KEYS = AMENITIES.map(({ key }) => key)

/**
 * The AI advisor page: a criteria column beside the chat. The applied criteria are kept in
 * sessionStorage so a visit to a listing and Back does not reset them. Opened from the listings page
 * with a search in the URL (`?q=…&min_price=…`), it starts from that search: its filters become the
 * criteria and its keyword waits, unsent, in the chat input.
 *
 * @returns the page.
 */
export default function AdvancedSearchPage() {
  // State lifting: track filters from SidebarFilter and pass to AIChat
  const [currentFilters, setCurrentFilters] = useState<Record<string, unknown>>({})
  const [filtersOpen, setFiltersOpen] = useState(false)
  // Saving waits for the restore, otherwise the empty first state would overwrite the saved one.
  const [hasRestoredCriteria, setHasRestoredCriteria] = useState(false)
  const [draftMessage, setDraftMessage] = useState("")
  // Bumping this remounts the criteria form so it shows criteria that arrived with a link.
  const [filterFormVersion, setFilterFormVersion] = useState(0)

  useEffect(() => {
    const fromLink = decodeSearchParams(new URLSearchParams(window.location.search), AMENITY_KEYS)
    if (fromLink.hasSearch) {
      setCurrentFilters(fromLink.filters)
      writeSearchSession(window.sessionStorage, FILTER_FORM_SESSION_KEY, filtersToFormSnapshot(fromLink.filters, AMENITY_KEYS))
      setFilterFormVersion((version) => version + 1)
      setDraftMessage(fromLink.query)
      // Used once: a reload must not bring back criteria the buyer has since changed.
      window.history.replaceState(null, "", window.location.pathname)
    } else {
      const saved = readSearchSession(window.sessionStorage, CRITERIA_SESSION_KEY)
      if (saved) setCurrentFilters(saved)
    }
    setHasRestoredCriteria(true)
  }, [])

  useEffect(() => {
    if (hasRestoredCriteria) writeSearchSession(window.sessionStorage, CRITERIA_SESSION_KEY, currentFilters)
  }, [hasRestoredCriteria, currentFilters])

  const handleApplyFilters = (filters: Record<string, unknown>) => {
    setCurrentFilters(filters)
  }

  const handleCloseFilters = useCallback(() => setFiltersOpen(false), [])

  const filterSummary = formatFilterSummary(currentFilters, AMENITIES)

  return (
    <div className="h-dvh overflow-hidden flex flex-col bg-background">
      <div className="shrink-0">
        <Header />
      </div>

      <main id="main-content" className="flex-1 min-h-0 flex overflow-hidden">
        {/* Criteria panel: a drawer on mobile, a fixed-width column on desktop. */}
        <FilterDrawer
          isOpen={filtersOpen}
          onClose={handleCloseFilters}
          titleId={FILTER_TITLE_ID}
          desktopClassName="lg:static lg:w-[340px] lg:shrink-0 lg:border-r lg:border-border lg:p-4"
        >
          <SidebarFilter
            key={filterFormVersion}
            onApplyFilters={handleApplyFilters}
            onClose={handleCloseFilters}
            title="Tiêu chí tư vấn"
            applyLabel="Áp dụng cho trợ lý"
            titleId={FILTER_TITLE_ID}
            persistenceKey={FILTER_FORM_SESSION_KEY}
          />
        </FilterDrawer>

        <section className="flex-1 min-w-0 h-full overflow-hidden">
          <AIChat filters={currentFilters} criteria={filterSummary} onEditCriteria={() => setFiltersOpen(true)} draftMessage={draftMessage} />
        </section>
      </main>
    </div>
  )
}
