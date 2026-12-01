"use client"

// The theme control: light, dark or "follow the system" (the default). The header shows it as an
// icon button with a small panel on desktop, and as a row of three options in the phone menu.
// Both are native radio groups, so arrow keys move between the options and apply them at once.

import { useEffect, useId, useRef, useState, type FocusEvent, type MouseEvent } from "react"
import { Check, Monitor, Moon, Sun, type LucideIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { ThemeChoice } from "@/lib/theme"
import { useThemeChoice } from "@/lib/use-theme"

/** The three choices in display order, with their label and icon. */
const THEME_OPTIONS: Array<{ value: ThemeChoice; label: string; icon: LucideIcon }> = [
  { value: "light", label: "Sáng", icon: Sun },
  { value: "dark", label: "Tối", icon: Moon },
  { value: "system", label: "Theo hệ thống", icon: Monitor },
]

/** Name of the group, shown in the phone menu and read out on desktop. */
const GROUP_LABEL = "Giao diện"

/**
 * The three theme choices as a radio group.
 * @param props.layout - "list": one row per choice with a check mark (desktop panel);
 *   "segmented": three side-by-side options under a visible label (phone menu).
 * @param props.onPointerChoice - called after a choice is clicked with a pointer (not after arrow
 *   keys, which move through the options and must keep the panel open).
 * @returns the fieldset.
 */
export function ThemeChoiceGroup({ layout, onPointerChoice }: {
  layout: "list" | "segmented"
  onPointerChoice?: () => void
}) {
  const [choice, setChoice] = useThemeChoice()
  const groupName = useId()
  const isSegmented = layout === "segmented"

  /**
   * Report a pointer click on an option; keyboard activation (Space, arrow keys) has `detail` 0.
   * Deferred, so the label first hands the click to its radio and the choice applies before the
   * caller unmounts the group.
   * @param event - the click on the option's label.
   */
  function handleClick(event: MouseEvent<HTMLLabelElement>) {
    if (event.detail > 0 && onPointerChoice) window.setTimeout(onPointerChoice)
  }

  return (
    <fieldset className="min-w-0">
      <legend className={isSegmented ? "px-3 pb-1.5 text-xs font-medium text-muted-foreground" : "sr-only"}>
        {GROUP_LABEL}
      </legend>
      <div className={isSegmented ? "grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" : "flex flex-col"}>
        {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
          <label
            key={value}
            onClick={handleClick}
            className={cn(
              "flex cursor-pointer items-center rounded-md text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
              isSegmented
                ? "min-h-11 flex-col justify-center gap-0.5 px-1 text-center text-xs text-muted-foreground hover:text-foreground has-[:checked]:bg-card has-[:checked]:text-primary has-[:checked]:shadow-sm dark:has-[:checked]:bg-background"
                : "min-h-10 gap-3 px-3 text-foreground hover:bg-accent hover:text-accent-foreground has-[:checked]:text-primary",
            )}
          >
            <input
              type="radio"
              name={groupName}
              value={value}
              checked={choice === value}
              onChange={() => setChoice(value)}
              className="sr-only"
            />
            <Icon className="h-4 w-4 shrink-0" aria-hidden />
            <span className={isSegmented ? "leading-tight" : "flex-1"}>{label}</span>
            {!isSegmented && (
              <Check aria-hidden className={cn("h-4 w-4 shrink-0", choice === value ? "visible" : "invisible")} />
            )}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/**
 * Desktop theme control: an icon button showing the current choice, opening a small panel with the
 * three choices. Escape, a click outside or tabbing away closes the panel.
 * @returns the button and, while open, its panel.
 */
export function ThemeMenu() {
  const [choice] = useThemeChoice()
  const [isOpen, setIsOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const current = THEME_OPTIONS.find((option) => option.value === choice) ?? THEME_OPTIONS[2]
  const CurrentIcon = current.icon

  useEffect(() => {
    if (!isOpen) return
    panelRef.current?.querySelector<HTMLInputElement>("input:checked")?.focus()

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return
      setIsOpen(false)
      buttonRef.current?.focus()
    }
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      setIsOpen(false)
    }
    document.addEventListener("keydown", handleKeyDown)
    document.addEventListener("pointerdown", handlePointerDown)
    return () => {
      document.removeEventListener("keydown", handleKeyDown)
      document.removeEventListener("pointerdown", handlePointerDown)
    }
  }, [isOpen])

  /**
   * Close the panel when keyboard focus moves to an element outside the button and the panel. A blur
   * without a next element is a press on an option's label (or on the page, which the pointerdown
   * listener handles); closing then would remove the option before its click lands.
   * @param event - the blur, whose relatedTarget is where focus goes next.
   */
  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    const nextFocus = event.relatedTarget as Node | null
    if (nextFocus && !event.currentTarget.contains(nextFocus)) setIsOpen(false)
  }

  /** A pointer choice is final: close the panel and hand focus back to the button. */
  function closeAfterPointerChoice() {
    setIsOpen(false)
    buttonRef.current?.focus()
  }

  return (
    <div className="relative" onBlur={handleBlur}>
      <Button
        ref={buttonRef}
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`${GROUP_LABEL}: ${current.label.toLowerCase()}`}
        title={GROUP_LABEL}
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setIsOpen((wasOpen) => !wasOpen)}
      >
        <CurrentIcon className="h-4 w-4" aria-hidden />
      </Button>
      {isOpen && (
        <div
          ref={panelRef}
          id={panelId}
          className="absolute right-0 top-full z-50 mt-2 w-48 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          <ThemeChoiceGroup layout="list" onPointerChoice={closeAfterPointerChoice} />
        </div>
      )}
    </div>
  )
}
