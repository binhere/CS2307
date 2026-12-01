// Tests for the theme logic: resolving the visitor's choice against the system preference, the
// inline script that applies it before the first paint and keeps following changes, and storing it.
// Run with: npm test (node --test, TypeScript sources loaded with --experimental-strip-types).
import assert from "node:assert/strict"
import { beforeEach, test } from "node:test"

/** In-memory stand-in for localStorage that can be switched to throw, like blocked site data. */
class MemoryStorage {
  constructor() {
    this.items = new Map()
    this.isBlocked = false
  }
  getItem(key) {
    if (this.isBlocked) throw new Error("SecurityError")
    return this.items.has(key) ? this.items.get(key) : null
  }
  setItem(key, value) {
    if (this.isBlocked) throw new Error("SecurityError")
    this.items.set(key, String(value))
  }
  removeItem(key) {
    if (this.isBlocked) throw new Error("SecurityError")
    this.items.delete(key)
  }
}

const dispatchedEvents = []
globalThis.window = {
  localStorage: new MemoryStorage(),
  dispatchEvent(event) {
    dispatchedEvents.push(event)
    return true
  },
}

const {
  DARK_SCHEME_QUERY,
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  buildThemeScript,
  parseThemeChoice,
  readThemeChoice,
  resolveTheme,
  saveThemeChoice,
} = await import("./theme.ts")

/**
 * Run the inline theme script against a stand-in browser.
 * @param options.stored - the stored choice, or null for none.
 * @param options.isSystemDark - the operating system's initial preference.
 * @param options.isStorageBlocked - whether localStorage throws.
 * @returns accessors for the `dark` class and triggers for the events the script listens to.
 */
function runThemeScript({ stored = null, isSystemDark = false, isStorageBlocked = false } = {}) {
  const classNames = new Set()
  const listeners = new Map()
  const systemListeners = []
  const systemQuery = {
    matches: isSystemDark,
    addEventListener(type, listener) {
      if (type === "change") systemListeners.push(listener)
    },
  }
  const storage = new MemoryStorage()
  if (stored !== null) storage.setItem(THEME_STORAGE_KEY, stored)
  storage.isBlocked = isStorageBlocked
  const browserWindow = {
    document: {
      documentElement: {
        classList: {
          toggle(token, force) {
            if (force) classNames.add(token)
            else classNames.delete(token)
            return Boolean(force)
          },
        },
      },
    },
    localStorage: storage,
    matchMedia(query) {
      assert.equal(query, DARK_SCHEME_QUERY)
      return systemQuery
    },
    addEventListener(type, listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
  }
  new Function("window", buildThemeScript())(browserWindow)
  return {
    storage,
    isDark: () => classNames.has("dark"),
    setSystemDark(isDark) {
      systemQuery.matches = isDark
      systemListeners.forEach((listener) => listener())
    },
    dispatch(type, event) {
      ;(listeners.get(type) ?? []).forEach((listener) => listener(event))
    },
  }
}

beforeEach(() => {
  window.localStorage = new MemoryStorage()
  dispatchedEvents.length = 0
})

test("only an exact light or dark value is a choice; anything else follows the system", () => {
  assert.equal(parseThemeChoice("light"), "light")
  assert.equal(parseThemeChoice("dark"), "dark")
  for (const value of ["system", null, undefined, "", "Dark", "blue", 1]) {
    assert.equal(parseThemeChoice(value), "system")
  }
})

test("a choice wins over the system preference; system follows it", () => {
  assert.equal(resolveTheme("light", true), "light")
  assert.equal(resolveTheme("dark", false), "dark")
  assert.equal(resolveTheme("system", true), "dark")
  assert.equal(resolveTheme("system", false), "light")
})

test("the inline script applies the theme before the first paint", () => {
  assert.equal(runThemeScript({ isSystemDark: true }).isDark(), true)
  assert.equal(runThemeScript({ isSystemDark: false }).isDark(), false)
  assert.equal(runThemeScript({ stored: "light", isSystemDark: true }).isDark(), false)
  assert.equal(runThemeScript({ stored: "dark", isSystemDark: false }).isDark(), true)
  assert.equal(runThemeScript({ stored: "garbage", isSystemDark: true }).isDark(), true)
})

test("blocked storage falls back to the system theme instead of breaking the page", () => {
  assert.equal(runThemeScript({ isStorageBlocked: true, isSystemDark: true }).isDark(), true)
  assert.equal(runThemeScript({ isStorageBlocked: true, isSystemDark: false }).isDark(), false)
})

test("without a choice the page follows the system live; with one it does not", () => {
  const following = runThemeScript({ isSystemDark: false })
  following.setSystemDark(true)
  assert.equal(following.isDark(), true)
  following.setSystemDark(false)
  assert.equal(following.isDark(), false)

  const fixed = runThemeScript({ stored: "light", isSystemDark: false })
  fixed.setSystemDark(true)
  assert.equal(fixed.isDark(), false)
})

test("a choice announced in this tab applies at once and outlives a system change", () => {
  const browser = runThemeScript({ isStorageBlocked: true, isSystemDark: false })
  browser.dispatch(THEME_CHANGE_EVENT, { detail: "dark" })
  assert.equal(browser.isDark(), true)
  browser.setSystemDark(false)
  assert.equal(browser.isDark(), true)
  browser.dispatch(THEME_CHANGE_EVENT, { detail: "system" })
  assert.equal(browser.isDark(), false)
})

test("a choice made in another tab applies through the storage event", () => {
  const browser = runThemeScript({ isSystemDark: false })
  browser.storage.setItem(THEME_STORAGE_KEY, "dark")
  browser.dispatch("storage", { key: "unrelated-key" })
  assert.equal(browser.isDark(), false)
  browser.dispatch("storage", { key: THEME_STORAGE_KEY })
  assert.equal(browser.isDark(), true)
  browser.storage.items.clear()
  browser.dispatch("storage", { key: null })
  assert.equal(browser.isDark(), false)
})

test("saving stores light and dark, removes the key for system, and announces the choice", () => {
  saveThemeChoice("dark")
  assert.equal(window.localStorage.getItem(THEME_STORAGE_KEY), "dark")
  assert.equal(readThemeChoice(), "dark")
  saveThemeChoice("system")
  assert.equal(window.localStorage.getItem(THEME_STORAGE_KEY), null)
  assert.equal(readThemeChoice(), "system")
  assert.deepEqual(dispatchedEvents.map((event) => [event.type, event.detail]), [
    [THEME_CHANGE_EVENT, "dark"],
    [THEME_CHANGE_EVENT, "system"],
  ])
})

test("with storage blocked the choice still holds for this page view", () => {
  window.localStorage.isBlocked = true
  assert.doesNotThrow(() => saveThemeChoice("light"))
  assert.equal(readThemeChoice(), "light")
  assert.equal(dispatchedEvents.at(-1).detail, "light")
})
