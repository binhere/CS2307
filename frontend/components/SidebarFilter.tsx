"use client"

import { AdvancedFilter } from "@/components/advanced-filter"

interface SidebarFilterProps {
  onApplyFilters?: (filters: Record<string, unknown>) => void
  onClose?: () => void
  title?: string
  applyLabel?: string
  titleId?: string
  persistenceKey?: string
}

/**
 * Wraps the filter form in a full-height column.
 *
 * @param props - callbacks and labels forwarded to AdvancedFilter, including titleId and persistenceKey.
 * @returns the filter column.
 */
export function SidebarFilter({
  onApplyFilters,
  onClose,
  title,
  applyLabel,
  titleId,
  persistenceKey,
}: SidebarFilterProps) {
  return (
    <div className="flex h-full flex-col gap-4">
      <div className="min-h-0 flex-1">
        <AdvancedFilter
          onApplyFilters={(filters) => onApplyFilters?.(filters)}
          onClose={onClose}
          title={title}
          applyLabel={applyLabel}
          titleId={titleId}
          persistenceKey={persistenceKey}
        />
      </div>
    </div>
  )
}
