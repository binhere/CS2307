"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Heart, RefreshCw } from "lucide-react"
import { Footer } from "@/components/footer"
import { Header } from "@/components/header"
import { PropertyCard } from "@/components/property-card"
import { RequireSignIn } from "@/components/require-sign-in"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/lib/auth-context"
import { toListingId } from "@/lib/compare-selection"
import { mapWithConcurrency } from "@/lib/concurrency"
import { fetchJson, HttpError, isAbortError, type ApiEnvelope } from "@/lib/http"
import { fetchListingDetails, type ListingDetailsLoad } from "@/lib/listing-details"

/** Path of this page, where sign-in brings the visitor back. */
const SAVED_LISTINGS_PATH = "/tin-da-luu"

/** Detail requests in flight at once: a long saved list must not flood the browser or the backend. */
const DETAIL_CONCURRENCY = 4

/** Id of the page heading, the focus target once the last card is unsaved. */
const HEADING_ID = "saved-listings-heading"

/** The listing fields the property card shows, as GET /api/properties/[id] returns them. */
interface SavedProperty {
  id: string | number
  listing_id?: number | string
  title?: string | null
  price_range?: string | number | null
  area: number | null
  address?: string | null
  description?: string | null
  images?: string[] | null
  listing_type?: string | null
  bedrooms: number | null
  bathrooms: number | null
  posted_date?: string | null
}

/** Where one saved listing's details stand: loading, shown, gone from the catalog, or failed to load. */
type ListingLoad = { status: "loading" } | ListingDetailsLoad<SavedProperty>

/** Why the list of saved ids could not be shown. */
type SavedIdsFailure = "expired" | "error"

/**
 * The "Tin đã lưu" page: the signed-in visitor's saved listings as property cards.
 * @returns the page element; the list itself needs an account and is behind RequireSignIn.
 */
export default function SavedListingsPage() {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="sticky top-0 z-40 w-full">
        <Header />
      </header>

      <main id="main-content" className="flex-1 container mx-auto px-4 py-8">
        <h1 id={HEADING_ID} tabIndex={-1} className="mb-6 text-2xl font-bold text-foreground focus:outline-none">
          Tin đã lưu
        </h1>
        <RequireSignIn returnPath={SAVED_LISTINGS_PATH}>
          <SavedListings />
        </RequireSignIn>
      </main>

      <Footer />
    </div>
  )
}

/**
 * Fetches the saved listing ids, then each listing's details a few at a time, and shows them as
 * cards in the order the backend returns them. Unsaving a card removes it from the page.
 * @returns the card grid, or its loading, empty or error state.
 */
function SavedListings() {
  const { token } = useAuth()
  const [savedIds, setSavedIds] = useState<number[] | null>(null)
  const [savedIdsFailure, setSavedIdsFailure] = useState<SavedIdsFailure | null>(null)
  const [loads, setLoads] = useState<Record<number, ListingLoad>>({})
  const [retryCount, setRetryCount] = useState(0)
  const [announcement, setAnnouncement] = useState("")
  const listRef = useRef<HTMLUListElement>(null)
  // Position of the card just unsaved, so focus can move to the card that takes its place.
  const pendingFocusIndexRef = useRef<number | null>(null)

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    setSavedIds(null)
    setSavedIdsFailure(null)
    setLoads({})

    const loadAll = async () => {
      try {
        const payload = await fetchJson<ApiEnvelope<unknown[]>>("/api/feedback/saved", {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
          cache: "no-store",
        })
        const ids: number[] = []
        for (const value of payload?.data ?? []) {
          const id = toListingId(value)
          if (id !== null && !ids.includes(id)) ids.push(id)
        }
        // The backend lists saved ids by listing id, not by when they were saved, so that order is kept.
        setSavedIds(ids)
        setLoads(Object.fromEntries(ids.map((id) => [id, { status: "loading" } as ListingLoad])))
        await mapWithConcurrency(
          ids,
          DETAIL_CONCURRENCY,
          async (id) => {
            const load = await fetchListingDetails<SavedProperty>(id, controller.signal)
            if (load && !controller.signal.aborted) setLoads((previous) => ({ ...previous, [id]: load }))
          },
          controller.signal,
        )
      } catch (error) {
        if (isAbortError(error)) return
        setSavedIdsFailure(error instanceof HttpError && error.status === 401 ? "expired" : "error")
      }
    }
    void loadAll()
    return () => controller.abort()
  }, [token, retryCount])

  useEffect(() => {
    const index = pendingFocusIndexRef.current
    if (index === null) return
    pendingFocusIndexRef.current = null
    const items = listRef.current?.querySelectorAll<HTMLElement>(":scope > li")
    const nextItem = items && items.length > 0 ? items[Math.min(index, items.length - 1)] : null
    const nextLink = nextItem?.querySelector<HTMLElement>("a")
    if (nextLink) nextLink.focus()
    else document.getElementById(HEADING_ID)?.focus()
  }, [savedIds])

  /**
   * Drops an unsaved listing from the page and keeps keyboard focus on the card list.
   * @param id - the listing id.
   * @param index - its position among the cards on screen.
   */
  const handleUnsaved = (id: number, index: number) => {
    pendingFocusIndexRef.current = index
    setAnnouncement("Đã bỏ lưu tin")
    setSavedIds((previous) => previous?.filter((savedId) => savedId !== id) ?? previous)
  }

  const retry = () => setRetryCount((count) => count + 1)

  if (savedIdsFailure === "expired") {
    return (
      <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive-soft p-4 text-sm text-destructive">
        Phiên đăng nhập đã hết hạn. Vui lòng{" "}
        <Link
          href={`/dang-nhap?next=${encodeURIComponent(SAVED_LISTINGS_PATH)}`}
          className="font-medium underline underline-offset-4"
        >
          đăng nhập lại
        </Link>
        .
      </p>
    )
  }

  if (savedIdsFailure === "error") {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4 text-sm text-destructive">
        <span>Không tải được tin đã lưu. Vui lòng thử lại.</span>
        <Button type="button" variant="outline" size="sm" onClick={retry}>
          <RefreshCw className="h-4 w-4" aria-hidden />
          Thử lại
        </Button>
      </div>
    )
  }

  if (savedIds === null) {
    return (
      <>
        <p role="status" className="sr-only">Đang tải tin đã lưu…</p>
        <SavedCardSkeletonGrid count={3} />
      </>
    )
  }

  const shownIds = savedIds.filter((id) => {
    const status = loads[id]?.status
    return status === "loading" || status === "found"
  })
  const missingCount = savedIds.filter((id) => loads[id]?.status === "missing").length
  const failedCount = savedIds.filter((id) => loads[id]?.status === "failed").length
  const isLoadingDetails = savedIds.some((id) => loads[id]?.status === "loading")

  return (
    <div className="space-y-4">
      <p role="status" className="sr-only">
        {announcement}
      </p>

      {failedCount > 0 && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4 text-sm text-destructive">
          <span>Không tải được {failedCount} tin. Vui lòng thử lại.</span>
          <Button type="button" variant="outline" size="sm" onClick={retry}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            Thử lại
          </Button>
        </div>
      )}

      {shownIds.length === 0 && failedCount === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <Heart className="h-10 w-10 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-semibold text-foreground">Chưa có tin đã lưu</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Bấm biểu tượng trái tim trên một tin để lưu lại và xem sau.
          </p>
          <Button asChild className="mt-4">
            <Link href="/">Tìm nhà</Link>
          </Button>
        </div>
      ) : (
        <>
          {!isLoadingDetails && <p className="text-sm text-muted-foreground">{shownIds.length} tin</p>}
          <ul ref={listRef} className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {shownIds.map((id, index) => {
              const load = loads[id]
              return (
                <li key={id} className="min-w-0">
                  {load?.status === "found" ? (
                    <PropertyCard
                      property={load.listing}
                      variant="compact"
                      source="saved"
                      onSavedChange={(isSaved) => {
                        if (!isSaved) handleUnsaved(id, index)
                      }}
                    />
                  ) : (
                    <SavedCardSkeleton />
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}

      {missingCount > 0 && (
        <p className="text-sm text-muted-foreground">
          {missingCount} tin đã lưu không còn hiển thị: tin có thể đã hết hạn hoặc bị gỡ.
        </p>
      )}
    </div>
  )
}

/**
 * Placeholder in the shape of a compact property card while its details load.
 * @returns a pulsing card outline, hidden from assistive technology.
 */
function SavedCardSkeleton() {
  return (
    <div aria-hidden className="overflow-hidden rounded-xl border border-border bg-card">
      <Skeleton className="aspect-16/10 w-full rounded-none sm:aspect-4/3" />
      <div className="space-y-3 p-4">
        <Skeleton className="h-6 w-2/5" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-4 w-3/5" />
      </div>
    </div>
  )
}

/**
 * A grid of card placeholders shown before the saved ids arrive.
 * @param props.count - how many placeholders to show.
 * @returns the placeholder grid.
 */
function SavedCardSkeletonGrid({ count }: { count: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: count }, (_, index) => (
        <SavedCardSkeleton key={index} />
      ))}
    </div>
  )
}
