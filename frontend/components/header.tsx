"use client"

import { BarChart3, Building2, ChevronDown, Heart, KeyRound, LogOut, Menu, Search, Sparkles, SquarePlus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { useEffect, useId, useRef, useState, type RefObject } from "react"
import { usePathname } from "next/navigation"
import { useAuth } from "@/lib/auth-context"
import { useLlmSettingsStatus } from "@/lib/llm-settings"
import { cn } from "@/lib/utils"
import { ThemeChoiceGroup, ThemeMenu } from "@/components/theme-toggle"

/** Route of the bring-your-own-key settings page. */
const LLM_SETTINGS_PATH = "/cai-dat-ai"

/** Classes of one row in a menu panel: a 44px touch target. */
const MENU_ITEM_CLASS =
  "flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:text-primary"

const NAV_ITEMS = [
  { href: "/", label: "Tìm nhà", icon: Search },
  { href: "/tim-kiem-chuyen-sau", label: "Tư vấn AI", icon: Sparkles },
]

/**
 * The site logo linking home: icon, name and tagline.
 * @param props.shouldHideNameWhenCrowded - show only the icon below 640px and from 768px to 1023px (the
 *   name stays for screen readers): there the two tabs and, from 768px, the row of controls need the room
 *   (signed out, the tabs wrapped at 768px).
 * @returns the logo link.
 */
export function Logo({ shouldHideNameWhenCrowded = false }: { shouldHideNameWhenCrowded?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2 shrink-0">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <Building2 className="h-5 w-5" />
      </span>
      <span className={cn("leading-tight", shouldHideNameWhenCrowded && "sr-only sm:not-sr-only md:sr-only lg:not-sr-only")}>
        <span className="block font-bold tracking-tight text-foreground">BATDONGSAN AI</span>
        <span className="hidden sm:block text-xs text-muted-foreground">Tư vấn bất động sản TP.HCM</span>
      </span>
    </Link>
  )
}

/**
 * Closing behaviour shared by the header's panels: Escape closes and returns focus to the button,
 * a pointer press outside closes, and opening moves focus to the first link or button inside.
 * @param isOpen - whether the panel is showing.
 * @param close - hides the panel.
 * @param buttonRef - the button that toggles the panel.
 * @param panelRef - the panel.
 * @returns nothing; the listeners live only while the panel is open.
 */
function useDismissablePanel(
  isOpen: boolean,
  close: () => void,
  buttonRef: RefObject<HTMLButtonElement | null>,
  panelRef: RefObject<HTMLDivElement | null>,
) {
  useEffect(() => {
    if (!isOpen) return
    panelRef.current?.querySelector<HTMLElement>("a, button")?.focus()

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return
      close()
      buttonRef.current?.focus()
    }
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      close()
    }
    document.addEventListener("keydown", handleKeyDown)
    document.addEventListener("pointerdown", handlePointerDown)
    return () => {
      document.removeEventListener("keydown", handleKeyDown)
      document.removeEventListener("pointerdown", handlePointerDown)
    }
  }, [isOpen, close, buttonRef, panelRef])
}

/**
 * The signed-in visitor's pages: saved listings, the data dashboard and AI settings, plus signing out.
 * Rendered in the desktop account panel and in the phone menu, so both list the same places.
 * @param props.pathname - the current route, to mark the matching link.
 * @param props.llmSettingsHref - the AI settings link (it brings the visitor back afterwards).
 * @param props.hasLlmKey - whether an API key is saved in this browser.
 * @param props.onSignOut - signs the visitor out.
 * @returns the list of links and the sign-out button.
 */
function AccountLinks({ pathname, llmSettingsHref, hasLlmKey, onSignOut }: {
  pathname: string | null
  llmSettingsHref: string
  hasLlmKey: boolean
  onSignOut: () => void
}) {
  return (
    <>
      <Link href="/tin-da-luu" className={MENU_ITEM_CLASS} aria-current={pathname === "/tin-da-luu" ? "page" : undefined}>
        <Heart className="h-4 w-4 shrink-0" aria-hidden />
        Tin đã lưu
      </Link>
      <Link href="/du-lieu" className={MENU_ITEM_CLASS} aria-current={pathname === "/du-lieu" ? "page" : undefined}>
        <BarChart3 className="h-4 w-4 shrink-0" aria-hidden />
        Dữ liệu
      </Link>
      <Link href={llmSettingsHref} className={MENU_ITEM_CLASS} aria-current={pathname === LLM_SETTINGS_PATH ? "page" : undefined}>
        <KeyRound className="h-4 w-4 shrink-0" aria-hidden />
        <span className="flex flex-col leading-tight">
          Cài đặt AI
          <span className="text-xs font-normal text-muted-foreground">{hasLlmKey ? "Đã lưu API key" : "Chưa có API key"}</span>
        </span>
      </Link>
      <div className="my-1 border-t border-border" />
      <button type="button" onClick={onSignOut} className={MENU_ITEM_CLASS}>
        <LogOut className="h-4 w-4 shrink-0" aria-hidden />
        Đăng xuất
      </button>
    </>
  )
}

/**
 * Site header: logo, two primary tabs, "Đăng tin", the theme switch and the account area. A signed-in
 * visitor's pages sit in one account panel opened from the avatar; a signed-out visitor sees the AI
 * settings key and sign-in links instead. Below 768px everything but the tabs moves into a menu panel.
 * @returns the header bar.
 */
export function Header() {
  const pathname = usePathname()
  const { user, logout, loading } = useAuth()
  const hasLlmKey = useLlmSettingsStatus() === "ready"
  const isOnLlmSettings = pathname === LLM_SETTINGS_PATH
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isAccountOpen, setIsAccountOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const menuPanelRef = useRef<HTMLDivElement>(null)
  const accountButtonRef = useRef<HTMLButtonElement>(null)
  const accountPanelRef = useRef<HTMLDivElement>(null)
  const menuPanelId = useId()
  const accountPanelId = useId()
  // Sign-in and sign-up bring the visitor back to this page instead of the default destination.
  const authNextQuery = pathname ? `?next=${encodeURIComponent(pathname)}` : ""
  // Return to the current page after saving a key.
  const llmSettingsHref = isOnLlmSettings || !pathname
    ? LLM_SETTINGS_PATH
    : `${LLM_SETTINGS_PATH}?next=${encodeURIComponent(pathname)}`
  const displayName = user ? user.display_name || user.username : ""

  useEffect(() => {
    setIsMenuOpen(false)
    setIsAccountOpen(false)
  }, [pathname])

  const closeMenu = useRef(() => setIsMenuOpen(false)).current
  const closeAccount = useRef(() => setIsAccountOpen(false)).current
  useDismissablePanel(isMenuOpen, closeMenu, menuButtonRef, menuPanelRef)
  useDismissablePanel(isAccountOpen, closeAccount, accountButtonRef, accountPanelRef)

  return (
    <div className="relative border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
      <div className="container mx-auto px-4 h-16 flex items-center justify-between gap-2 sm:gap-4">
        <Logo shouldHideNameWhenCrowded />

        <nav aria-label="Điều hướng chính" className="flex items-center gap-1 rounded-full bg-muted p-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const isExact = pathname === href
            // A listing's detail page belongs to the search tab visually; only an exact match is the current page.
            const isActive = isExact || (href === "/" && Boolean(pathname?.startsWith("/chi-tiet/")))
            return (
              <Link
                key={href}
                href={href}
                aria-current={isExact ? "page" : undefined}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  isActive
                    ? "bg-card text-primary shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="hidden h-4 w-4 sm:block" aria-hidden />
                <span>{label}</span>
              </Link>
            )
          })}
        </nav>

        <div className="hidden md:flex items-center gap-2 shrink-0">
          <Button asChild variant="secondary" size="sm">
            <Link href="/dang-tin" aria-current={pathname === "/dang-tin" ? "page" : undefined}>
              <SquarePlus className="h-4 w-4" aria-hidden />
              Đăng tin
            </Link>
          </Button>
          {!user && (
            <Button asChild variant="ghost" size="icon-sm" className="relative">
              <Link
                href={llmSettingsHref}
                aria-label={hasLlmKey ? "Cài đặt AI, đã lưu API key" : "Cài đặt AI"}
                title="Cài đặt AI"
                aria-current={isOnLlmSettings ? "page" : undefined}
              >
                <KeyRound className="h-4 w-4" aria-hidden />
                {hasLlmKey && (
                  <span aria-hidden className="absolute right-1 top-1 h-2 w-2 rounded-full bg-success ring-2 ring-card" />
                )}
              </Link>
            </Button>
          )}
          <ThemeMenu />
          {loading ? null : user ? (
            <div className="relative">
              <button
                ref={accountButtonRef}
                type="button"
                aria-label={`Tài khoản ${displayName}`}
                aria-expanded={isAccountOpen}
                aria-controls={accountPanelId}
                onClick={() => setIsAccountOpen((isOpen) => !isOpen)}
                className="flex h-9 items-center gap-2 rounded-full py-1 pl-1 pr-2 text-sm text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full bg-secondary text-xs font-semibold uppercase text-secondary-foreground">
                  {displayName.slice(0, 1)}
                </span>
                <span className="hidden lg:block max-w-32 truncate font-medium">{displayName}</span>
                <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform motion-reduce:transition-none", isAccountOpen && "rotate-180")} aria-hidden />
              </button>
              {isAccountOpen && (
                <div
                  ref={accountPanelRef}
                  id={accountPanelId}
                  className="absolute right-0 top-full z-50 mt-2 w-64 rounded-lg border border-border bg-card p-1 shadow-lg"
                >
                  <p className="truncate px-3 pt-2 pb-1 text-xs text-muted-foreground">{displayName}</p>
                  <AccountLinks pathname={pathname} llmSettingsHref={llmSettingsHref} hasLlmKey={hasLlmKey} onSignOut={logout} />
                </div>
              )}
            </div>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm" className="hidden lg:inline-flex">
                <Link href={`/dang-ky${authNextQuery}`}>Đăng ký</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href={`/dang-nhap${authNextQuery}`}>Đăng nhập</Link>
              </Button>
            </>
          )}
        </div>

        <Button
          ref={menuButtonRef}
          type="button"
          variant="ghost"
          size="icon-sm"
          className="md:hidden shrink-0"
          aria-label={isMenuOpen ? "Đóng menu" : "Mở menu"}
          aria-expanded={isMenuOpen}
          aria-controls={menuPanelId}
          onClick={() => setIsMenuOpen((isOpen) => !isOpen)}
        >
          {isMenuOpen ? <X className="h-4 w-4" aria-hidden /> : <Menu className="h-4 w-4" aria-hidden />}
        </Button>
      </div>

      {isMenuOpen && (
        <div
          ref={menuPanelRef}
          id={menuPanelId}
          className="md:hidden absolute inset-x-0 top-full z-40 border-b border-border bg-card p-2 shadow-lg sm:inset-x-auto sm:right-4 sm:w-72 sm:rounded-b-lg sm:border"
        >
          <Link href="/dang-tin" className={MENU_ITEM_CLASS} aria-current={pathname === "/dang-tin" ? "page" : undefined}>
            <SquarePlus className="h-4 w-4 shrink-0" aria-hidden />
            Đăng tin
          </Link>
          {loading ? null : user ? (
            <div className="mt-1 border-t border-border pt-1">
              <p className="flex min-h-11 items-center gap-3 px-3 text-sm text-muted-foreground">
                <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold uppercase text-secondary-foreground">
                  {displayName.slice(0, 1)}
                </span>
                <span className="truncate font-medium text-foreground">{displayName}</span>
              </p>
              <AccountLinks pathname={pathname} llmSettingsHref={llmSettingsHref} hasLlmKey={hasLlmKey} onSignOut={logout} />
            </div>
          ) : (
            <>
              <Link href={llmSettingsHref} className={MENU_ITEM_CLASS} aria-current={isOnLlmSettings ? "page" : undefined}>
                <KeyRound className="h-4 w-4 shrink-0" aria-hidden />
                <span className="flex flex-col leading-tight">
                  Cài đặt AI
                  {hasLlmKey && <span className="text-xs font-normal text-muted-foreground">Đã lưu API key</span>}
                </span>
              </Link>
              <div className="mt-1 border-t border-border pt-1">
                <Link href={`/dang-nhap${authNextQuery}`} className={MENU_ITEM_CLASS}>Đăng nhập</Link>
                <Link href={`/dang-ky${authNextQuery}`} className={MENU_ITEM_CLASS}>Đăng ký</Link>
              </div>
            </>
          )}
          <div className="mt-1 border-t border-border pt-2 pb-1">
            <ThemeChoiceGroup layout="segmented" />
          </div>
        </div>
      )}
    </div>
  )
}
