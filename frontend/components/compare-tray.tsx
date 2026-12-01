"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  COMPARE_LIMIT,
  buildComparePath,
  clearComparison,
  removeFromComparison,
  useCompareSelection,
} from "@/lib/compare-selection"
import { formatPrice } from "@/lib/format"

/**
 * CSS custom property on <html> holding the height of a page's own fixed bottom bar (the listing
 * page's price bar on phones), so the tray sits above it instead of covering it.
 */
const PAGE_BOTTOM_BAR_HEIGHT_PROPERTY = "--page-bottom-bar-height"

/**
 * CSS custom property on <html> holding the tray's height while it shows, for page parts sized to
 * the viewport (e.g. a sticky full-height column) that must end above the tray.
 */
const COMPARE_TRAY_HEIGHT_PROPERTY = "--compare-tray-height"

/** The fewest listings worth comparing. */
const MINIMUM_COMPARED_LISTINGS = 2

/**
 * Whether the tray belongs on a route: the pages that show property cards and scroll normally.
 * The advisor fills the screen with its chat composer at the bottom, which a fixed tray would
 * cover, and /so-sanh is the comparison itself.
 * @param pathname - the current path, or null before the router knows it.
 * @returns true on the search page, a listing page and the saved-listings page.
 */
function isTrayRoute(pathname: string | null): boolean {
  if (!pathname) return false
  return pathname === "/" || pathname === "/tin-da-luu" || pathname.startsWith("/chi-tiet/")
}

/**
 * Callback ref for a page's own fixed bottom bar: publishes the bar's height (0 while hidden by a
 * breakpoint) so the compare tray stacks above it, and clears it when the bar unmounts.
 * @param element - the bar element, or null when React detaches the ref.
 * @returns a cleanup function that stops observing and removes the published height.
 */
export function reportPageBottomBar(element: HTMLElement | null): (() => void) | undefined {
  if (!element) return undefined
  const root = document.documentElement
  const publishHeight = () => {
    root.style.setProperty(PAGE_BOTTOM_BAR_HEIGHT_PROPERTY, `${element.getBoundingClientRect().height}px`)
  }
  publishHeight()
  const observer = new ResizeObserver(publishHeight)
  observer.observe(element)
  return () => {
    observer.disconnect()
    root.style.removeProperty(PAGE_BOTTOM_BAR_HEIGHT_PROPERTY)
  }
}

/**
 * Moves focus to the page's main landmark after the tray disappears under it, so keyboard focus
 * is not dropped onto the document body.
 */
function focusMainContent(): void {
  const main = document.getElementById("main-content")
  if (!main) return
  if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1")
  main.focus({ preventScroll: true })
}

/**
 * Sticky bar at the bottom of the card pages while at least one listing is picked for comparison:
 * the picks with a remove button each, "Xóa tất cả", and the "So sánh" link (enabled from two picks).
 * It also adds an in-flow spacer of its own height, so the end of the page can scroll above it, and
 * publishes that height as --compare-tray-height on <html> for viewport-sized page parts.
 * @returns the tray, its spacer and a status line for screen readers; only the status line when hidden.
 */
export function CompareTray() {
  const selection = useCompareSelection()
  const pathname = usePathname()
  const headingId = useId()
  const trayRef = useRef<HTMLElement | null>(null)
  const [trayHeight, setTrayHeight] = useState(0)
  const [announcement, setAnnouncement] = useState("")
  // Index of the remove button to focus after a removal re-renders the list; null when none.
  const pendingFocusIndexRef = useRef<number | null>(null)

  const isVisible = isTrayRoute(pathname) && selection.length > 0
  const canCompare = selection.length >= MINIMUM_COMPARED_LISTINGS

  const measureTray = useCallback((element: HTMLElement | null) => {
    trayRef.current = element
    if (!element) return undefined
    const root = document.documentElement
    const updateHeight = () => {
      const height = element.getBoundingClientRect().height
      setTrayHeight(height)
      root.style.setProperty(COMPARE_TRAY_HEIGHT_PROPERTY, `${height}px`)
    }
    updateHeight()
    const observer = new ResizeObserver(updateHeight)
    observer.observe(element)
    // A ref callback that returns a cleanup is not called again with null, so clear the ref here.
    return () => {
      observer.disconnect()
      root.style.removeProperty(COMPARE_TRAY_HEIGHT_PROPERTY)
      trayRef.current = null
    }
  }, [])

  useEffect(() => {
    const index = pendingFocusIndexRef.current
    if (index === null) return
    pendingFocusIndexRef.current = null
    const removeButtons = trayRef.current?.querySelectorAll<HTMLButtonElement>("[data-compare-remove]")
    const target = removeButtons?.[Math.min(index, removeButtons.length - 1)]
    if (target) target.focus()
    else focusMainContent()
  }, [selection])

  /**
   * Drops one listing from the comparison and keeps focus on the next remove button.
   * @param id - the listing id.
   * @param index - its position in the tray.
   * @param name - the title or price read out in the announcement.
   */
  const handleRemove = (id: number, index: number, name: string) => {
    pendingFocusIndexRef.current = index
    setAnnouncement(`Đã bỏ ${name} khỏi so sánh`)
    removeFromComparison(id)
  }

  const handleClear = () => {
    setAnnouncement("Đã xóa tất cả tin khỏi so sánh")
    clearComparison()
    focusMainContent()
  }

  return (
    <>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {isVisible && (
        <>
          {/* Bottom padding for the page: the fixed tray (and a page bar under it) must not hide its end. */}
          <div aria-hidden style={{ height: `calc(${trayHeight}px + var(${PAGE_BOTTOM_BAR_HEIGHT_PROPERTY}, 0px))` }} />
          <section
            ref={measureTray}
            aria-labelledby={headingId}
            className="fixed inset-x-0 z-30 border-t border-border bg-card/95 backdrop-blur"
            style={{
              bottom: `var(${PAGE_BOTTOM_BAR_HEIGHT_PROPERTY}, 0px)`,
              // The home indicator area is the page bar's to clear when one sits below the tray.
              paddingBottom: `calc(0.75rem + max(0px, env(safe-area-inset-bottom, 0px) - var(${PAGE_BOTTOM_BAR_HEIGHT_PROPERTY}, 0px)))`,
            }}
          >
            <div className="container mx-auto grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 pt-3 sm:flex">
              <h2 id={headingId} className="shrink-0 text-sm font-semibold text-foreground">
                Tin đã chọn{" "}
                <span className="font-normal text-muted-foreground">
                  {selection.length}/{COMPARE_LIMIT}
                </span>
              </h2>

              <div className="col-start-1 row-start-2 flex min-w-0 items-center gap-3 sm:flex-1">
                <ul className="flex min-w-0 gap-2 overflow-x-auto py-0.5">
                  {selection.map((listing, index) => {
                    const price = formatPrice(listing.price)
                    const name = listing.title ?? price
                    return (
                      <li
                        key={listing.id}
                        className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-border bg-background pl-3 pr-1 text-sm"
                      >
                        <span className="font-semibold text-price">{price}</span>
                        {listing.title && (
                          <span className="hidden max-w-40 truncate text-muted-foreground md:inline">{listing.title}</span>
                        )}
                        <button
                          type="button"
                          data-compare-remove
                          aria-label={`Bỏ ${name} khỏi so sánh`}
                          onClick={() => handleRemove(listing.id, index, name)}
                          className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <X className="h-4 w-4" aria-hidden />
                        </button>
                      </li>
                    )
                  })}
                </ul>
                {!canCompare && (
                  <p className="hidden shrink-0 text-xs text-muted-foreground min-[400px]:block">
                    Chọn thêm tin để so sánh
                  </p>
                )}
              </div>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="col-start-2 row-start-1 justify-self-end text-primary"
                onClick={handleClear}
              >
                Xóa tất cả
              </Button>

              {canCompare ? (
                <Button asChild size="sm" className="col-start-2 row-start-2 h-9">
                  <Link href={buildComparePath(selection.map((listing) => listing.id))}>So sánh</Link>
                </Button>
              ) : (
                <Button type="button" size="sm" disabled className="col-start-2 row-start-2 h-9">
                  So sánh
                </Button>
              )}
            </div>
          </section>
        </>
      )}
    </>
  )
}
