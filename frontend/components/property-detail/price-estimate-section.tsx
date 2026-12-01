'use client'

import { useEffect, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Info, Minus } from 'lucide-react'
import { DetailSection } from '@/components/property-detail/section'
import { formatPrice } from '@/lib/format'
import { fetchJson, readEnvelopeDetail, type ApiEnvelope } from '@/lib/http'

/** How the asking price sits against the model's estimate range. */
export type Verdict = 'below' | 'within' | 'above'

/** The `data` of GET /api/properties/[id]/price-estimate when the status is "success"; prices in tỷ VNĐ. */
export interface PriceEstimate {
  estimated_price: number
  lower_bound: number
  upper_bound: number
  asking_price: number
  diff_pct: number
  verdict: Verdict
}

/** Label, tint and icon of each verdict; shared with the comparison table so both say the same. */
export const VERDICTS: Record<Verdict, { label: string; className: string; Icon: typeof Minus }> = {
  below: { label: 'Thấp hơn mức ước tính', className: 'bg-success-soft text-success', Icon: ArrowDownRight },
  within: { label: 'Sát mức ước tính', className: 'bg-secondary text-secondary-foreground', Icon: Minus },
  above: { label: 'Cao hơn mức ước tính', className: 'bg-warning-soft text-warning', Icon: ArrowUpRight },
}

/**
 * Tells buyers whether the asking price is fair, or calmly says why no estimate exists.
 *
 * @param props.propertyId - listing id from the URL; the estimate is fetched from it alone
 * @returns the estimate section, an unavailable note, or null while loading or on failure
 */
export function PriceEstimateSection({ propertyId }: { propertyId: string }) {
  const [estimate, setEstimate] = useState<PriceEstimate | null>(null)
  const [unavailable, setUnavailable] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setEstimate(null)
    setUnavailable(null)
    fetchJson<ApiEnvelope<PriceEstimate>>(`/api/properties/${encodeURIComponent(propertyId)}/price-estimate`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((payload) => {
        if (payload?.status === 'success' && payload.data) setEstimate(payload.data)
        // "" when the backend gives no reason: the section then shows its heading line only.
        else if (payload?.status === 'unavailable') setUnavailable(readEnvelopeDetail(payload) ?? '')
      })
      // A failed or aborted estimate simply hides the section; the listing itself is unaffected.
      .catch(() => {})
    return () => controller.abort()
  }, [propertyId])

  // Unscorable listings (missing fields, outside the training domain) say why instead of vanishing.
  if (!estimate) {
    if (unavailable === null) return null
    return (
      <DetailSection title="Định giá AI">
        <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm text-muted-foreground">
          <Info className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
          <span>Chưa có định giá cho tin này.{unavailable ? ` ${unavailable}` : ''}</span>
        </p>
      </DetailSection>
    )
  }

  const verdict = VERDICTS[estimate.verdict]
  const diff = `${estimate.diff_pct > 0 ? '+' : ''}${estimate.diff_pct.toLocaleString('vi-VN')}%`

  return (
    <DetailSection title="Định giá AI" description="So sánh giá rao với mức giá mô hình học máy ước tính cho khu vực này.">
      <div className="space-y-2">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-base font-semibold ${verdict.className}`}>
          <verdict.Icon className="h-4 w-4" aria-hidden="true" />
          {verdict.label} ({diff})
        </span>
        <div>
          <p className="text-sm text-muted-foreground">Giá ước tính</p>
          <p className="text-lg font-semibold text-foreground">{formatPrice(estimate.estimated_price)}</p>
          <p className="text-sm text-muted-foreground">
            Khoảng {formatPrice(estimate.lower_bound)} – {formatPrice(estimate.upper_bound)}
          </p>
        </div>
      </div>
      <p className="mt-4 text-xs text-muted-foreground">
        Ước tính tham khảo dựa trên diện tích, số phòng ngủ, vị trí và pháp lý của các tin đăng đã thu thập; không
        phải giá thẩm định hay giá giao dịch.
      </p>
    </DetailSection>
  )
}
