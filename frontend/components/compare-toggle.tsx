"use client"

import { Check, Plus } from "lucide-react"
import { buttonVariants } from "@/components/ui/button"
import {
  COMPARE_LIMIT,
  addToComparison,
  isComparisonFull,
  removeFromComparison,
  useCompareSelection,
  type ComparedListing,
} from "@/lib/compare-selection"
import { cn } from "@/lib/utils"

interface CompareToggleProps {
  /** The listing this toggle adds to or removes from the comparison. */
  listing: ComparedListing
  /** "overlay": a pill over a card photo; "button": an outline button on the listing page. */
  appearance?: "overlay" | "button"
  className?: string
}

/**
 * Picks a listing for side-by-side comparison, or drops it again. When three other listings are
 * already picked it says so and does nothing, so an earlier pick is never pushed out.
 * @param props.listing - id, title and price of the listing, stored for the compare tray.
 * @param props.appearance - "overlay" on property cards, "button" on the listing page.
 * @param props.className - extra classes, e.g. for positioning.
 * @returns a toggle button (aria-pressed), marked aria-disabled while the comparison is full.
 */
export function CompareToggle({ listing, appearance = "overlay", className }: CompareToggleProps) {
  const selection = useCompareSelection()
  const isSelected = selection.some((item) => item.id === listing.id)
  const isBlocked = !isSelected && isComparisonFull(selection)

  const handleClick = () => {
    if (isSelected) removeFromComparison(listing.id)
    else if (!isBlocked) addToComparison(listing)
  }

  const appearanceClass =
    appearance === "overlay"
      ? cn(
          "inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          isSelected
            ? "bg-primary text-primary-foreground hover:bg-primary/90"
            : isBlocked
              ? "cursor-not-allowed bg-card/90 text-muted-foreground"
              : "bg-card/90 text-foreground hover:bg-card",
        )
      : cn(
          buttonVariants({ variant: isSelected ? "secondary" : "outline", size: "sm" }),
          !isSelected && "bg-card",
          isBlocked && "cursor-not-allowed text-muted-foreground hover:bg-card hover:text-muted-foreground",
        )

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      // Not `disabled`: the button stays focusable so keyboard and screen reader users hear why.
      aria-disabled={isBlocked || undefined}
      onClick={handleClick}
      className={cn(appearanceClass, className)}
    >
      {isSelected ? (
        <Check className="size-3.5" aria-hidden />
      ) : (
        !isBlocked && <Plus className="size-3.5" aria-hidden />
      )}
      {isBlocked ? (
        <>
          Đã đủ {COMPARE_LIMIT} tin
          <span className="sr-only">. Bỏ bớt một tin trong thanh so sánh để thêm tin này</span>
        </>
      ) : (
        "So sánh"
      )}
    </button>
  )
}
