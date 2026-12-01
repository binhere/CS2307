'use client'

import { CalendarDays, MapPin } from 'lucide-react'
import { formatDate, formatPrice, formatPricePerM2, getListingBadge } from '@/lib/format'
import { cn } from '@/lib/utils'

interface PropertyHeaderProps {
  property: {
    title: string
    price_range: string
    area: number | null
    address: string
    listing_type: string
    posted_date?: string | null
  }
}

/**
 * Opens the listing with its title, address and a price-first figure block.
 *
 * @param props.property - title, price text, area in m2 (null when unknown), address, listing type and optional posted date
 * @returns the header card with the price as the largest figure, then area and unit price
 */
export function PropertyHeader({ property }: PropertyHeaderProps) {
  const badge = getListingBadge(property.listing_type)
  const pricePerM2 = formatPricePerM2(property.price_range, property.area)
  const postedDate = formatDate(property.posted_date)

  const secondaryStats = [
    { label: 'Diện tích', value: property.area ? `${property.area} m²` : '—' },
    { label: 'Đơn giá', value: pricePerM2 ?? '—' },
  ]

  return (
    <div className="rounded-xl border border-border bg-card p-5 md:p-6">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {badge && <span className={cn('rounded-md px-2 py-0.5 font-semibold', badge.className)}>{badge.text}</span>}
        {postedDate && (
          <span className="flex items-center gap-1">
            <CalendarDays className="h-3.5 w-3.5" />
            Đăng ngày {postedDate}
          </span>
        )}
      </div>

      <h1 className="text-xl md:text-2xl font-bold leading-snug text-foreground text-balance">{property.title}</h1>

      <p className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground">
        <MapPin className="mt-0.5 h-4 w-4 flex-shrink-0" />
        <span>{property.address}</span>
      </p>

      <dl className="mt-5 space-y-3 rounded-lg bg-muted/60 px-4 py-4">
        <div>
          <dt className="text-xs text-muted-foreground">Mức giá</dt>
          <dd className="mt-0.5 text-2xl font-bold text-price md:text-3xl">{formatPrice(property.price_range)}</dd>
        </div>
        <div className="grid grid-cols-2 gap-4 border-t border-border pt-3">
          {secondaryStats.map((stat) => (
            <div key={stat.label}>
              <dt className="text-xs text-muted-foreground">{stat.label}</dt>
              <dd className="mt-0.5 text-base font-semibold text-foreground">{stat.value}</dd>
            </div>
          ))}
        </div>
      </dl>
    </div>
  )
}
