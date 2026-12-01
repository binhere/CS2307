"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { Heart, MapPin, Camera, Bed, Bath, Maximize, ArrowRight } from "lucide-react"
import { CompareToggle } from "@/components/compare-toggle"
import { useAuth } from "@/lib/auth-context"
import { toListingId } from "@/lib/compare-selection"
import { getSavedListingIds, setSavedListing } from "@/lib/feedback"
import { getPropertyThumbnailSrc, PROPERTY_IMAGE_FALLBACK } from "@/lib/property-images"
import { formatDate, formatPrice, formatPricePerM2, getListingBadge } from "@/lib/format"
import { cn } from "@/lib/utils"

interface PropertyCardProps {
  property: {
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
  variant?: "list" | "compact"
  /** Where the card is shown, recorded with save/unsave feedback (e.g. "search_bar", "chat", "similar"). */
  source?: string
  /** Called after the visitor saves or unsaves the listing, e.g. so the saved-listings page can drop it. */
  onSavedChange?: (isSaved: boolean) => void
}

/**
 * A listing summary card for the results grid, chat bubbles and similar-listing rows.
 * The whole card opens the detail page through the title's stretched link; the compare toggle and
 * the save button sit above it as siblings so neither nests inside the link.
 *
 * @param props.property - the listing fields shown on the card.
 * @param props.variant - "compact" for the grid, "list" for a wide row when the container allows.
 * @param props.source - where the card is shown, recorded with save feedback.
 * @param props.onSavedChange - optional; receives the new saved state after the save button is pressed.
 * @returns the card article.
 */
export function PropertyCard({ property, variant = "list", source = "search_bar", onSavedChange }: PropertyCardProps) {
  const hasPropertyImage = Boolean(property.images?.[0]?.trim())
  const imageUrl = getPropertyThumbnailSrc(property.images?.[0])
  const badge = getListingBadge(property.listing_type)
  const { user } = useAuth()
  const [saved, setSaved] = useState(false)
  const [imageFailed, setImageFailed] = useState(!hasPropertyImage)
  const isCompact = variant === "compact"
  const pricePerM2 = formatPricePerM2(property.price_range, property.area)
  const postedDate = formatDate(property.posted_date)

  const listingId = property.listing_id ?? property.id
  // Compare by the listing id, which the detail and estimate routes accept; a card without a
  // numeric one (none known today) simply has no compare toggle.
  const compareListingId = toListingId(listingId)

  // Reflect the real saved state on load (and when the user logs in/out).
  useEffect(() => {
    let active = true
    getSavedListingIds().then((set) => {
      if (active) setSaved(set.has(Number(listingId)))
    })
    return () => {
      active = false
    }
  }, [user, listingId])

  const handleCardClick = () => {
    // Lets the detail page paint instantly from the card payload.
    sessionStorage.setItem('selectedProperty', JSON.stringify(property))
  }

  const handleSave = () => {
    const next = !saved
    setSaved(next)
    setSavedListing(listingId, next, source)
    onSavedChange?.(next)
  }

  const specs = [
    property.area !== null && property.area !== undefined && { icon: Maximize, text: `${property.area} m²` },
    property.bedrooms !== null && property.bedrooms !== undefined && { icon: Bed, text: `${property.bedrooms} PN` },
    property.bathrooms !== null && property.bathrooms !== undefined && { icon: Bath, text: `${property.bathrooms} WC` },
  ].filter(Boolean) as { icon: typeof Bed; text: string }[]

  return (
    // The card adapts to its container (not the viewport) so it also fits inside chat bubbles.
    <article className="@container group relative h-full overflow-hidden rounded-xl border border-border bg-card transition-[transform,border-color,box-shadow] hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lg has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      <div className={cn("flex h-full flex-col", !isCompact && "@lg:flex-row")}>
        <div
          className={cn(
            "relative w-full flex-shrink-0 overflow-hidden bg-muted",
            isCompact ? "aspect-[16/10] sm:aspect-[4/3]" : "aspect-[16/10] @lg:aspect-auto @lg:min-h-[210px] @lg:w-[42%] @3xl:w-[300px]",
          )}
        >
          <Image
            src={imageFailed ? PROPERTY_IMAGE_FALLBACK : imageUrl}
            alt=""
            fill
            className="object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
            onError={() => setImageFailed(true)}
          />

          {badge && (
            <span className={cn("absolute left-3 top-3 rounded-md px-2 py-0.5 text-xs font-semibold shadow-sm", badge.className)}>
              {badge.text}
            </span>
          )}

          {/* Make it clear that the repeated fallback is not a real photo of the listing. */}
          {imageFailed ? (
            <span className="absolute bottom-3 left-3 rounded bg-black/60 px-2 py-0.5 text-xs text-white">Ảnh minh họa</span>
          ) : (
            property.images && property.images.length > 1 && (
              <span className="absolute bottom-3 right-3 flex items-center gap-1 rounded bg-black/60 px-2 py-0.5 text-xs text-white">
                <Camera className="h-3 w-3" />
                {property.images.length}
              </span>
            )
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col p-4">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className={cn("font-bold text-price", isCompact ? "text-lg" : "text-xl")}>
              {formatPrice(property.price_range)}
            </span>
            {pricePerM2 && <span className="text-xs text-muted-foreground">~{pricePerM2}</span>}
          </div>

          <h3 className="mt-1 line-clamp-2 text-sm font-semibold leading-snug text-foreground transition-colors group-hover:text-primary">
            <Link
              href={`/chi-tiet/${property.id}`}
              onClick={handleCardClick}
              className="outline-none after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
            >
              {property.title || "Bất động sản chưa cập nhật tiêu đề"}
            </Link>
          </h3>

          {specs.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {specs.map(({ icon: Icon, text }) => (
                <span key={text} className="flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs font-medium text-foreground">
                  <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                  {text}
                </span>
              ))}
            </div>
          )}

          <p className="mt-2.5 flex items-start gap-1.5 text-sm text-muted-foreground">
            <MapPin className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <span className="line-clamp-1">{property.address || "Địa chỉ đang cập nhật"}</span>
          </p>

          {!isCompact && property.description && (
            <p className="mt-2 hidden text-sm text-muted-foreground @lg:line-clamp-2">{property.description}</p>
          )}

          <div className="mt-auto flex items-center justify-between pt-3 text-xs text-muted-foreground">
            <span>{postedDate ? `Đăng ${postedDate}` : ""}</span>
            <span aria-hidden="true" className="flex items-center gap-1 font-medium text-primary">
              Xem chi tiết
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
            </span>
          </div>
        </div>
      </div>

      <div className="absolute right-3 top-3 z-10 flex items-center gap-2">
        {compareListingId !== null && (
          <CompareToggle
            listing={{ id: compareListingId, title: property.title ?? null, price: property.price_range ?? null }}
          />
        )}
        <button
          type="button"
          aria-label={saved ? "Bỏ lưu tin" : "Lưu tin"}
          aria-pressed={saved}
          className="rounded-full bg-card/90 p-2 shadow-sm transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={handleSave}
        >
          <Heart className={cn("h-4 w-4", saved ? "fill-primary text-primary" : "text-foreground")} />
        </button>
      </div>
    </article>
  )
}
