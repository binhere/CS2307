'use client'

import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'

interface PropertyDetailBreadcrumbProps {
  property: {
    address: string
  }
}

export function PropertyDetailBreadcrumb({ property }: PropertyDetailBreadcrumbProps) {
  const district = property.address?.split(',').slice(-2, -1)[0]?.trim()

  return (
    <nav aria-label="Đường dẫn trang" className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
      <Link href="/" className="flex min-h-6 shrink-0 items-center gap-1 font-medium hover:text-foreground transition-colors">
        <ChevronLeft className="h-4 w-4 sm:hidden" />
        Tìm nhà
      </Link>
      {district && (
        <>
          <ChevronRight className="h-4 w-4 shrink-0" />
          <span className="min-w-0 truncate text-foreground">{district}</span>
        </>
      )}
    </nav>
  )
}
