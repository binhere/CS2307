"use client"

// React access to the theme (lib/theme.ts): the visitor's choice for the theme control, and the
// theme actually shown for code that cannot use CSS variables (the knowledge graph's canvas).

import { useCallback, useSyncExternalStore } from "react"
import {
  readThemeChoice,
  saveThemeChoice,
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  type ResolvedTheme,
  type ThemeChoice,
} from "@/lib/theme"

/**
 * Subscribe to choice changes from this tab (THEME_CHANGE_EVENT) and other tabs (`storage`).
 * @param onChange - called after any change.
 * @returns a function that removes both listeners.
 */
function subscribeToThemeChoice(onChange: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY) onChange()
  }
  window.addEventListener(THEME_CHANGE_EVENT, onChange)
  window.addEventListener("storage", handleStorage)
  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, onChange)
    window.removeEventListener("storage", handleStorage)
  }
}

/**
 * Server snapshot: storage does not exist during SSR, so the server renders the default.
 * @returns "system".
 */
function getServerThemeChoice(): ThemeChoice {
  return "system"
}

/**
 * The visitor's theme choice and a setter that stores and applies a new one.
 * @returns a pair: the current choice ("system" on the server and during hydration) and the setter.
 */
export function useThemeChoice(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const choice = useSyncExternalStore(subscribeToThemeChoice, readThemeChoice, getServerThemeChoice)
  const setChoice = useCallback((nextChoice: ThemeChoice) => saveThemeChoice(nextChoice), [])
  return [choice, setChoice]
}

/**
 * Watch the `dark` class on <html>, the single place where the theme script records the shown theme.
 * @param onChange - called when the class list of <html> changes.
 * @returns a function that stops watching.
 */
function subscribeToShownTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
  return () => observer.disconnect()
}

/**
 * The theme on screen right now.
 * @returns "dark" when <html> carries the `dark` class, otherwise "light".
 */
function readShownTheme(): ResolvedTheme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light"
}

/**
 * Server snapshot of the shown theme: the server cannot know it.
 * @returns "light".
 */
function getServerShownTheme(): ResolvedTheme {
  return "light"
}

/**
 * The theme on screen, re-rendering the caller when it changes (a new choice, another tab, or the
 * operating system switching while the choice is "system").
 * @returns "light" or "dark"; "light" on the server and during hydration.
 */
export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(subscribeToShownTheme, readShownTheme, getServerShownTheme)
}
