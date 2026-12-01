// Light and dark theme. The visitor picks light, dark or "follow the system" (the default until they
// pick); the choice lives in localStorage and resolves against the operating system's
// prefers-color-scheme into the `dark` class on <html>, which switches the tokens in app/globals.css.
// One code path applies the theme: the script built by buildThemeScript(), which app/layout.tsx runs
// before the first paint and which then keeps listening for later changes. The React side
// (lib/use-theme.ts) only stores a new choice and announces it with THEME_CHANGE_EVENT.
// No React import here: app/layout.tsx is a server component and imports this module.

/** What the visitor picked; "system" follows the operating system's setting. */
export type ThemeChoice = "light" | "dark" | "system"

/** The theme actually shown. */
export type ResolvedTheme = "light" | "dark"

/** localStorage key of the visitor's choice; absent means "system". */
export const THEME_STORAGE_KEY = "theme-choice"

/** Window event announcing a new choice in this tab; its `detail` is the ThemeChoice. */
export const THEME_CHANGE_EVENT = "theme-choice-change"

/** Media query that matches when the operating system asks for dark colours. */
export const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)"

/**
 * Read a stored value as a theme choice. Self-contained (no outside names) because
 * buildThemeScript() embeds its source text in the page.
 * @param value - the raw stored value, e.g. from localStorage.getItem (null when absent).
 * @returns "light" or "dark" when the value is exactly that, otherwise "system".
 */
export function parseThemeChoice(value: unknown): ThemeChoice {
  return value === "light" || value === "dark" ? value : "system"
}

/**
 * The theme to show for a choice. Self-contained for the same reason as parseThemeChoice.
 * @param choice - the visitor's choice.
 * @param isSystemDark - whether the operating system currently prefers dark colours.
 * @returns the chosen theme, or the system's when the choice is "system".
 */
export function resolveTheme(choice: ThemeChoice, isSystemDark: boolean): ResolvedTheme {
  if (choice === "system") return isSystemDark ? "dark" : "light"
  return choice
}

/** Names the theme script needs, passed in so its source stays self-contained. */
interface ThemeScriptSettings {
  storageKey: string
  changeEvent: string
  darkQuery: string
}

/** The browser globals the theme script uses: a subset of Window, so tests can pass a stand-in. */
interface ThemeScriptWindow {
  document: { documentElement: { classList: { toggle(token: string, force?: boolean): boolean } } }
  localStorage: { getItem(key: string): string | null }
  matchMedia?: (query: string) => {
    matches: boolean
    addEventListener?: (type: "change", listener: () => void) => void
  }
  addEventListener(type: string, listener: (event: { key?: string | null; detail?: unknown }) => void): void
}

/**
 * Apply the stored theme now and keep it applied: follows the operating system while the choice is
 * "system", a new choice from this tab (THEME_CHANGE_EVENT) and from other tabs (`storage`).
 * Runs as an inline script before React, so its source must not use any name from this module:
 * buildThemeScript() passes everything in.
 * @param browserWindow - the window (or a test stand-in).
 * @param settings - storage key, event name and media query.
 * @param parseChoice - parseThemeChoice.
 * @param resolve - resolveTheme.
 */
function installTheme(
  browserWindow: ThemeScriptWindow,
  settings: ThemeScriptSettings,
  parseChoice: (value: unknown) => ThemeChoice,
  resolve: (choice: ThemeChoice, isSystemDark: boolean) => ResolvedTheme,
): void {
  function readStoredChoice(): ThemeChoice {
    // Storage throws in some private modes and with site data blocked; the system theme still applies.
    try {
      return parseChoice(browserWindow.localStorage.getItem(settings.storageKey))
    } catch {
      return "system"
    }
  }
  const systemQuery = browserWindow.matchMedia ? browserWindow.matchMedia(settings.darkQuery) : null
  // Kept in memory so a choice made while storage is blocked survives a system theme change.
  let currentChoice = readStoredChoice()
  function apply(): void {
    const theme = resolve(currentChoice, Boolean(systemQuery && systemQuery.matches))
    browserWindow.document.documentElement.classList.toggle("dark", theme === "dark")
  }
  apply()
  if (systemQuery && systemQuery.addEventListener) systemQuery.addEventListener("change", apply)
  browserWindow.addEventListener(settings.changeEvent, (event) => {
    currentChoice = parseChoice(event.detail)
    apply()
  })
  browserWindow.addEventListener("storage", (event) => {
    // A null key means another tab cleared the whole storage.
    if (event.key !== null && event.key !== settings.storageKey) return
    currentChoice = readStoredChoice()
    apply()
  })
}

/**
 * Source of the inline script that app/layout.tsx puts in <head>: sets the `dark` class before the
 * first paint, so the page never flashes the wrong theme, and installs the listeners.
 * @returns JavaScript source that calls installTheme on `window`.
 */
export function buildThemeScript(): string {
  const settings: ThemeScriptSettings = {
    storageKey: THEME_STORAGE_KEY,
    changeEvent: THEME_CHANGE_EVENT,
    darkQuery: DARK_SCHEME_QUERY,
  }
  return `(${installTheme.toString()})(window, ${JSON.stringify(settings)}, ${parseThemeChoice.toString()}, ${resolveTheme.toString()})`
}

/** The choice kept for this page view when localStorage cannot be used. */
let unsavedChoice: ThemeChoice | null = null

/**
 * The visitor's current choice, for the theme control.
 * @returns the stored choice; the choice made in this page view when storage is unavailable;
 *   "system" when nothing was chosen.
 */
export function readThemeChoice(): ThemeChoice {
  try {
    return parseThemeChoice(window.localStorage.getItem(THEME_STORAGE_KEY))
  } catch {
    return unsavedChoice ?? "system"
  }
}

/**
 * Store a new choice and announce it; the theme script applies it and the theme hooks re-render.
 * "system" removes the stored value, so the default stays "follow the system".
 * @param choice - the new choice.
 */
export function saveThemeChoice(choice: ThemeChoice): void {
  unsavedChoice = choice
  try {
    if (choice === "system") window.localStorage.removeItem(THEME_STORAGE_KEY)
    else window.localStorage.setItem(THEME_STORAGE_KEY, choice)
  } catch {
    // Storage blocked or full: the choice still applies to this page view.
  }
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: choice }))
}
