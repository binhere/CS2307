"use client"

import { Suspense, useEffect, useId, useRef, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Award, Plus, RefreshCw, X } from "lucide-react"
import { Footer } from "@/components/footer"
import { Header } from "@/components/header"
import { VERDICTS, type PriceEstimate } from "@/components/property-detail/price-estimate-section"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { COMPARE_LIMIT, buildComparePath, parseCompareIds, removeFromComparison } from "@/lib/compare-selection"
import { computePricePerSquareMetre, pickBestIndexes, type BestDirection } from "@/lib/compare-table"
import { formatDate, formatPrice, formatPricePerM2 } from "@/lib/format"
import { fetchJson, isAbortError, type ApiEnvelope } from "@/lib/http"
import { fetchListingDetails, type ListingDetailsLoad } from "@/lib/listing-details"
import { getPropertyThumbnailSrc, PROPERTY_IMAGE_FALLBACK } from "@/lib/property-images"
import { cn } from "@/lib/utils"

/** Id of the page heading, the focus target once the last column is removed. */
const HEADING_ID = "compare-heading"

/** The listing fields the comparison shows, as GET /api/properties/[id] returns them. */
interface ComparedProperty {
  id: string | number
  listing_id?: number | string
  title?: string | null
  price_range?: string | number | null
  area: number | null
  bedrooms: number | null
  bathrooms: number | null
  legal_status?: string | null
  furnishing?: string | null
  /** Holds the ward ("Phường …") since the 2025 reorganisation; the column keeps its old name. */
  district?: string | null
  address?: string | null
  posted_date?: string | null
  images?: string[] | null
}

/** Where one column's listing stands. */
type ListingLoad = { status: "loading" } | ListingDetailsLoad<ComparedProperty>

/** Where one column's AI estimate stands; "unavailable" (no model yet, or not scorable) is a normal answer. */
type EstimateLoad =
  | { status: "loading" }
  | { status: "found"; estimate: PriceEstimate }
  | { status: "unavailable" }
  | { status: "failed" }

/** Everything one column shows. */
interface ColumnLoad {
  listing: ListingLoad
  estimate: EstimateLoad
}

const LOADING_COLUMN: ColumnLoad = { listing: { status: "loading" }, estimate: { status: "loading" } }

/** One row of the table: its label, how a listing's cell reads, and optionally which end is best. */
interface CompareRow {
  label: string
  renderValue: (listing: ComparedProperty) => React.ReactNode
  best?: {
    direction: BestDirection
    /** Visible mark on the best cell; says what "best" means for this row. */
    mark: string
    readValue: (listing: ComparedProperty) => number | null
  }
}

/**
 * Rounds price per m² to the one decimal shown, so two cells that read the same tie for best.
 * @param listing - the listing.
 * @returns million VNĐ per m² to one decimal, or null when unknown.
 */
function readDisplayedPricePerSquareMetre(listing: ComparedProperty): number | null {
  const value = computePricePerSquareMetre(listing.price_range, listing.area)
  return value === null ? null : Math.round(value * 10) / 10
}

/**
 * Reads a text field for display.
 * @param value - the field value.
 * @returns the trimmed text, or the "no information" mark when empty.
 */
function renderText(value: string | number | null | undefined): React.ReactNode {
  if (value === null || value === undefined || String(value).trim() === "") return <MissingValue />
  return String(value).trim()
}

const ROWS: CompareRow[] = [
  {
    label: "Mức giá",
    renderValue: (listing) => <span className="text-base font-bold text-price">{formatPrice(listing.price_range)}</span>,
  },
  {
    label: "Đơn giá",
    renderValue: (listing) => formatPricePerM2(listing.price_range, listing.area) ?? <MissingValue />,
    best: { direction: "lowest", mark: "Thấp nhất", readValue: readDisplayedPricePerSquareMetre },
  },
  {
    label: "Diện tích",
    renderValue: (listing) => (listing.area ? `${listing.area} m²` : <MissingValue />),
    best: { direction: "highest", mark: "Lớn nhất", readValue: (listing) => (listing.area && listing.area > 0 ? listing.area : null) },
  },
  { label: "Phòng ngủ", renderValue: (listing) => renderText(listing.bedrooms) },
  { label: "Phòng tắm", renderValue: (listing) => renderText(listing.bathrooms) },
  { label: "Pháp lý", renderValue: (listing) => renderText(listing.legal_status) },
  { label: "Nội thất", renderValue: (listing) => renderText(listing.furnishing) },
  {
    label: "Địa chỉ",
    renderValue: (listing) => (
      <>
        <span className="block font-medium">{renderText(listing.district)}</span>
        {listing.address && <span className="mt-0.5 block text-muted-foreground">{listing.address}</span>}
      </>
    ),
  },
  { label: "Ngày đăng", renderValue: (listing) => formatDate(listing.posted_date) ?? <MissingValue /> },
]

/**
 * Fetches a listing's AI price estimate.
 * @param id - the listing id.
 * @param signal - aborts the request.
 * @returns the estimate, "unavailable" when the backend has none (no model deployed yet, or the
 *   listing lacks what the model needs), "failed" on error, or null when aborted.
 */
async function fetchPriceEstimate(id: number, signal: AbortSignal): Promise<EstimateLoad | null> {
  try {
    const payload = await fetchJson<ApiEnvelope<PriceEstimate>>(`/api/properties/${id}/price-estimate`, {
      signal,
      cache: "no-store",
    })
    if (payload?.status === "success" && payload.data) return { status: "found", estimate: payload.data }
    return { status: "unavailable" }
  } catch (error) {
    return isAbortError(error) ? null : { status: "failed" }
  }
}

/**
 * The comparison page (/so-sanh?ids=1,2,3): up to three listings side by side. The ids live in the
 * URL so a comparison can be shared.
 * @returns the page wrapped in the Suspense boundary that useSearchParams needs.
 */
export default function ComparePage() {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="sticky top-0 z-40 w-full">
        <Header />
      </header>
      <main id="main-content" className="flex-1 container mx-auto min-w-0 px-4 py-8">
        <Suspense fallback={<h1 className="text-2xl font-bold text-foreground">So sánh tin đăng</h1>}>
          <CompareContent />
        </Suspense>
      </main>
      <Footer />
    </div>
  )
}

/**
 * Reads the ids from the URL, loads each listing and its estimate, and renders the table.
 * @returns the heading, the table and its states.
 */
function CompareContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const idsKey = parseCompareIds(searchParams.get("ids")).join(",")
  const ids = parseCompareIds(idsKey)
  const [columns, setColumns] = useState<Record<number, ColumnLoad>>({})
  const [retryCount, setRetryCount] = useState(0)
  const [announcement, setAnnouncement] = useState("")
  // One controller per listing id, so removing a column does not reload the others.
  const requestsRef = useRef(new Map<number, AbortController>())
  const tableRegionRef = useRef<HTMLDivElement>(null)
  // Position of the column just removed, so focus moves to the column that takes its place.
  const pendingFocusIndexRef = useRef<number | null>(null)
  const captionId = useId()

  useEffect(() => {
    const requests = requestsRef.current
    const wantedIds = parseCompareIds(idsKey)
    for (const [id, controller] of requests) {
      if (wantedIds.includes(id)) continue
      controller.abort()
      requests.delete(id)
    }
    for (const id of wantedIds) {
      if (requests.has(id)) continue
      const controller = new AbortController()
      requests.set(id, controller)
      setColumns((previous) => ({ ...previous, [id]: LOADING_COLUMN }))
      void fetchListingDetails<ComparedProperty>(id, controller.signal).then((listing) => {
        if (!listing || controller.signal.aborted) return
        setColumns((previous) => ({ ...previous, [id]: { ...(previous[id] ?? LOADING_COLUMN), listing } }))
      })
      void fetchPriceEstimate(id, controller.signal).then((estimate) => {
        if (!estimate || controller.signal.aborted) return
        setColumns((previous) => ({ ...previous, [id]: { ...(previous[id] ?? LOADING_COLUMN), estimate } }))
      })
    }
  }, [idsKey, retryCount])

  useEffect(() => {
    const requests = requestsRef.current
    return () => {
      for (const controller of requests.values()) controller.abort()
      requests.clear()
    }
  }, [])

  useEffect(() => {
    const index = pendingFocusIndexRef.current
    if (index === null) return
    pendingFocusIndexRef.current = null
    const removeButtons = tableRegionRef.current?.querySelectorAll<HTMLButtonElement>("[data-column-remove]")
    const target = removeButtons && removeButtons.length > 0 ? removeButtons[Math.min(index, removeButtons.length - 1)] : null
    if (target) target.focus()
    else document.getElementById(HEADING_ID)?.focus()
  }, [idsKey])

  const columnLoads = ids.map((id) => columns[id] ?? LOADING_COLUMN)
  const hasFailure = columnLoads.some((column) => column.listing.status === "failed" || column.estimate.status === "failed")

  /**
   * Reloads the columns whose listing or estimate failed.
   */
  const retryFailed = () => {
    ids.forEach((id, index) => {
      const column = columnLoads[index]
      if (column.listing.status !== "failed" && column.estimate.status !== "failed") return
      requestsRef.current.get(id)?.abort()
      requestsRef.current.delete(id)
    })
    setRetryCount((count) => count + 1)
  }

  /**
   * Drops one column: from the URL (so the link stays shareable) and from the compare tray's selection.
   * @param id - the listing id.
   * @param index - the column position.
   * @param name - the listing title or price, read out in the announcement.
   */
  const removeColumn = (id: number, index: number, name: string) => {
    const remainingIds = ids.filter((columnId) => columnId !== id)
    pendingFocusIndexRef.current = index
    removeFromComparison(id)
    setAnnouncement(`Đã bỏ ${name} khỏi so sánh`)
    router.replace(remainingIds.length > 0 ? buildComparePath(remainingIds) : "/so-sanh", { scroll: false })
  }

  const heading = (
    <h1 id={HEADING_ID} tabIndex={-1} className="text-2xl font-bold text-foreground focus:outline-none">
      So sánh tin đăng
    </h1>
  )

  if (ids.length === 0) {
    return (
      <>
        {heading}
        <p role="status" className="sr-only">
          {announcement}
        </p>
        <div className="mt-6 flex flex-col items-center rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <p className="font-semibold text-foreground">Chưa có tin để so sánh</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Bấm “So sánh” trên tối đa {COMPARE_LIMIT} tin, rồi bấm “So sánh” ở thanh cuối trang.
          </p>
          <Button asChild className="mt-4">
            <Link href="/">Tìm nhà</Link>
          </Button>
        </div>
      </>
    )
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {heading}
          <p className="mt-1 text-sm text-muted-foreground">
            {ids.length < 2 ? "Thêm ít nhất một tin nữa để so sánh." : `${ids.length} tin`}
          </p>
        </div>
        {ids.length < COMPARE_LIMIT && (
          <Button asChild variant="outline" className="bg-card">
            <Link href="/">
              <Plus className="h-4 w-4" aria-hidden />
              Thêm tin
            </Link>
          </Button>
        )}
      </div>

      <p role="status" className="sr-only">
        {announcement}
      </p>

      {hasFailure && (
        <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4 text-sm text-destructive">
          <span>Không tải được một số thông tin. Vui lòng thử lại.</span>
          <Button type="button" variant="outline" size="sm" onClick={retryFailed}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            Thử lại
          </Button>
        </div>
      )}

      {/* Phones scroll the table inside this box (first column pinned), never the page itself. `relative`
          makes the box the containing block of the cells' visually hidden labels, which otherwise widen the page. */}
      <div
        ref={tableRegionRef}
        role="region"
        aria-labelledby={captionId}
        tabIndex={0}
        className="relative mt-6 overflow-x-auto overscroll-x-contain rounded-xl border border-border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <table
          className="w-full table-fixed border-separate border-spacing-0 text-sm"
          style={{ minWidth: `calc(7rem + ${ids.length} * 13rem)` }}
        >
          <caption id={captionId} className="sr-only">
            Bảng so sánh {ids.length} tin đăng
          </caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 w-28 border-b border-r border-border bg-card p-3 text-left align-bottom sm:w-44">
                <span className="sr-only">Tiêu chí</span>
              </th>
              {ids.map((id, index) => (
                <ColumnHeader key={id} id={id} index={index} load={columnLoads[index].listing} onRemove={removeColumn} />
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => {
              const bestIndexes = row.best
                ? pickBestIndexes(
                    columnLoads.map((column) => (column.listing.status === "found" ? row.best!.readValue(column.listing.listing) : null)),
                    row.best.direction,
                  )
                : []
              return (
                <tr key={row.label}>
                  <RowHeader label={row.label} />
                  {columnLoads.map((column, index) => (
                    <td key={ids[index]} className="border-b border-border p-3 align-top text-foreground">
                      {column.listing.status === "found" ? (
                        <>
                          {row.renderValue(column.listing.listing)}
                          {row.best && bestIndexes.includes(index) && <BestMark text={row.best.mark} />}
                        </>
                      ) : column.listing.status === "loading" ? (
                        <Skeleton className="h-5 w-24" />
                      ) : (
                        <MissingValue />
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
            <tr>
              <RowHeader label="Định giá AI" isLast />
              {columnLoads.map((column, index) => (
                <td key={ids[index]} className="p-3 align-top text-foreground">
                  <EstimateCell load={column.estimate} />
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-xs text-muted-foreground">
        Định giá AI là ước tính tham khảo của mô hình học máy, không phải giá thẩm định hay giá giao dịch.
      </p>
    </>
  )
}

/**
 * The pinned first cell of a row, naming what the row compares.
 * @param props.label - the row label.
 * @param props.isLast - true for the last row, which draws no bottom border.
 * @returns a row header cell.
 */
function RowHeader({ label, isLast = false }: { label: string; isLast?: boolean }) {
  return (
    <th
      scope="row"
      className={cn(
        "sticky left-0 z-10 border-r border-border bg-card p-3 text-left align-top font-medium text-muted-foreground",
        !isLast && "border-b",
      )}
    >
      {label}
    </th>
  )
}

/**
 * The head of one listing column: photo, title linking to the listing, and a remove button.
 * @param props.id - the listing id.
 * @param props.index - the column position.
 * @param props.load - the listing's load state.
 * @param props.onRemove - removes the column; receives the id, the position and a name to announce.
 * @returns a column header cell.
 */
function ColumnHeader({
  id,
  index,
  load,
  onRemove,
}: {
  id: number
  index: number
  load: ListingLoad
  onRemove: (id: number, index: number, name: string) => void
}) {
  const listing = load.status === "found" ? load.listing : null
  const name = listing ? listing.title || formatPrice(listing.price_range) : `tin ${id}`

  return (
    <th scope="col" className="border-b border-border p-3 text-left align-top font-normal">
      {load.status === "loading" ? (
        <div className="space-y-2">
          <Skeleton className="aspect-4/3 w-full rounded-lg" />
          <Skeleton className="h-4 w-4/5" />
        </div>
      ) : listing ? (
        <div className="space-y-2">
          <ColumnPhoto image={listing.images?.[0]} />
          <Link
            href={`/chi-tiet/${id}`}
            className="line-clamp-3 font-semibold leading-snug text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {listing.title || "Bất động sản chưa cập nhật tiêu đề"}
          </Link>
        </div>
      ) : (
        <p className="text-muted-foreground">
          {load.status === "missing" ? (
            "Tin không còn hiển thị."
          ) : (
            <>
              Không tải được tin này.{" "}
              <Link href={`/chi-tiet/${id}`} className="font-medium text-primary hover:underline">
                Mở tin
              </Link>
            </>
          )}
        </p>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        data-column-remove
        className="-ml-2 mt-2 text-muted-foreground"
        onClick={() => onRemove(id, index, name)}
      >
        <X className="h-4 w-4" aria-hidden />
        Bỏ khỏi so sánh<span className="sr-only">: {name}</span>
      </Button>
    </th>
  )
}

/**
 * A listing's first photo, or the illustration when it has none or the photo fails to load.
 * @param props.image - the first image key or URL.
 * @returns the photo in a 4:3 box.
 */
function ColumnPhoto({ image }: { image?: string | null }) {
  const [hasFailed, setHasFailed] = useState(!image?.trim())
  return (
    <div className="relative aspect-4/3 w-full overflow-hidden rounded-lg bg-muted">
      <Image
        src={hasFailed ? PROPERTY_IMAGE_FALLBACK : getPropertyThumbnailSrc(image)}
        alt=""
        fill
        sizes="13rem"
        className="object-cover"
        onError={() => setHasFailed(true)}
      />
    </div>
  )
}

/**
 * Marks the best cell of a row with an icon and words, so it does not rely on colour.
 * @param props.text - what "best" means here, e.g. "Thấp nhất".
 * @returns the mark.
 */
function BestMark({ text }: { text: string }) {
  return (
    <span className="mt-1.5 flex w-fit items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-xs font-semibold text-success">
      <Award className="h-3.5 w-3.5" aria-hidden />
      {text}
    </span>
  )
}

/**
 * The AI estimate verdict of one listing, or why there is none.
 * @param props.load - the estimate's load state.
 * @returns the verdict with the estimated price, or a short note.
 */
function EstimateCell({ load }: { load: EstimateLoad }) {
  if (load.status === "loading") return <Skeleton className="h-6 w-32" />
  if (load.status === "unavailable") return <span className="text-muted-foreground">Chưa có định giá</span>
  if (load.status === "failed") return <span className="text-muted-foreground">Không tải được định giá</span>

  const verdict = VERDICTS[load.estimate.verdict]
  const difference = `${load.estimate.diff_pct > 0 ? "+" : ""}${load.estimate.diff_pct.toLocaleString("vi-VN")}%`
  return (
    <>
      <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold", verdict.className)}>
        <verdict.Icon className="h-3.5 w-3.5" aria-hidden />
        {verdict.label} ({difference})
      </span>
      <span className="mt-1.5 block text-muted-foreground">Ước tính {formatPrice(load.estimate.estimated_price)}</span>
    </>
  )
}

/**
 * A dash for a value the listing does not state, read out as words.
 * @returns the dash with a visually hidden label.
 */
function MissingValue() {
  return (
    <>
      <span aria-hidden className="text-muted-foreground">—</span>
      <span className="sr-only">Chưa có thông tin</span>
    </>
  )
}
