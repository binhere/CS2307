"use client"

import { useEffect, useRef } from "react"
import { cn } from "@/lib/utils"

/** Viewport width (Tailwind `lg`) from which the filter is a static column instead of a drawer. */
const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)"

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

interface FilterDrawerProps {
  /** Whether the mobile drawer is open; ignored from `lg` up, where the filter is always shown. */
  isOpen: boolean
  /** Called when the drawer should close (Escape, backdrop click, reaching `lg`). */
  onClose: () => void
  /** Id of the filter's title element, used as the dialog's accessible name. */
  titleId: string
  /** Classes that place the filter as a column from `lg` up; each page passes its own. */
  desktopClassName?: string
  children: React.ReactNode
}

/**
 * Lets one filter instance be a modal drawer on phones and a static column on desktop,
 * so the home and advisor pages share the same focus, scroll and dismissal behaviour.
 * Below `lg` and open it is a dialog: Escape and the backdrop close it, Tab stays inside,
 * focus returns to the opener on close and page scroll is locked.
 *
 * @param props - see FilterDrawerProps; `children` is the filter form.
 * @returns the wrapper holding a backdrop and the panel.
 */
export function FilterDrawer({ isOpen, onClose, titleId, desktopClassName, children }: FilterDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  // Pages pass inline callbacks; a ref keeps the effects below from re-running (and re-focusing) on every render.
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  // Reaching `lg` while open would leave a stale modal state behind, so close the drawer.
  useEffect(() => {
    if (!isOpen) return
    const mediaQuery = window.matchMedia(DESKTOP_MEDIA_QUERY)
    const handleChange = (event: MediaQueryListEvent) => {
      if (event.matches) onCloseRef.current()
    }
    if (mediaQuery.matches) onCloseRef.current()
    mediaQuery.addEventListener("change", handleChange)
    return () => mediaQuery.removeEventListener("change", handleChange)
  }, [isOpen])

  // Modal behaviour: scroll lock, initial focus, focus trap, Escape, and focus return.
  useEffect(() => {
    if (!isOpen) return
    const opener = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"

    const getFocusableElements = () =>
      Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []).filter(
        (element) => element.offsetParent !== null,
      )
    getFocusableElements()[0]?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        onCloseRef.current()
        return
      }
      if (event.key !== "Tab") return
      const focusable = getFocusableElements()
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      if (!panelRef.current?.contains(active)) {
        event.preventDefault()
        first.focus()
      } else if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener("keydown", handleKeyDown)

    return () => {
      document.removeEventListener("keydown", handleKeyDown)
      document.body.style.overflow = previousOverflow
      opener?.focus()
    }
  }, [isOpen])

  return (
    <aside className={cn(isOpen ? "max-lg:fixed max-lg:inset-0 max-lg:z-50" : "hidden", "lg:block", desktopClassName)}>
      <div aria-hidden="true" className="absolute inset-0 bg-black/40 lg:hidden" onClick={onClose} />
      <div
        ref={panelRef}
        role={isOpen ? "dialog" : undefined}
        aria-modal={isOpen ? true : undefined}
        aria-labelledby={isOpen ? titleId : undefined}
        className="absolute inset-y-0 left-0 w-[88%] max-w-sm p-3 lg:static lg:h-full lg:w-auto lg:max-w-none lg:p-0"
      >
        {children}
      </div>
    </aside>
  )
}
