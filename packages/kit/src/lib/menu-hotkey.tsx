import * as React from "react"
import { formatHotkey, isApplePlatform } from "./hotkey"
import { cn } from "./utils"

/** Removing is one key with two names: ⌫ on a Mac, Delete elsewhere. Either runs the entry. */
const REMOVE = "backspace"

/**
 * The one key of a press: what it types when that is a Latin letter or a digit (so Dvorak and
 * AZERTY get the letter printed on the key), else the key's place on the board (so it holds with a
 * Chinese input method on, or on a Cyrillic layout).
 */
function pressedKey(event: { key: string; code: string }) {
  const key = event.key.toLowerCase()
  if (/^[a-z0-9]$/.test(key)) return key
  if (key === "delete") return REMOVE
  return /^Key[A-Z]$/.test(event.code) ? event.code.slice(3).toLowerCase() : key
}

/** The entry of `menu` that a press runs by its `hotkey`. */
function entryOf(menu: Element, event: { key: string; code: string }) {
  const key = pressedKey(event)
  return [...menu.querySelectorAll<HTMLElement>("[data-hotkey]")].find((entry) => entry.dataset.hotkey === key)
}

// A menu's `onKeyDownCapture`: a press of an entry's `hotkey` runs that entry, before Base UI's
// type-ahead sees the letter. It reads the entries from the page, so an open menu renders nothing
// for it. A submenu is another popup and answers for its own entries; a field inside a menu keeps
// its typing; a held key runs nothing twice.
function runMenuHotkey(event: React.KeyboardEvent<HTMLElement>) {
  const menu = event.currentTarget
  const target = event.target as HTMLElement
  if (event.metaKey || event.ctrlKey || event.altKey) return
  if (!menu.contains(target) || target.closest("input, textarea, [contenteditable]")) return
  const item = entryOf(menu, event)
  if (!item) return
  event.preventDefault()
  event.stopPropagation()
  if (event.repeat || !menu.hasAttribute("data-open") || item.hasAttribute("data-disabled")) return
  item.click()
  // The focus is back where it was by now: the rest of a held key is not typed there.
  const { code } = event
  const hold = (next: KeyboardEvent) => {
    if (next.type === "keydown" && next.repeat && next.code === code) return next.preventDefault()
    document.removeEventListener("keydown", hold, true)
    document.removeEventListener("keyup", hold, true)
  }
  document.addEventListener("keydown", hold, true)
  document.addEventListener("keyup", hold, true)
}

// What an entry with a `hotkey` carries: the key for the menu to find and for a screen reader to say.
function hotkeyProps(hotkey: string | undefined) {
  if (!hotkey) return undefined
  const key = hotkey.toLowerCase()
  return {
    "data-hotkey": key,
    "aria-keyshortcuts": key === REMOVE ? "Backspace Delete" : key.toUpperCase(),
  }
}

// The key at the entry's end, in the column a submenu's chevron takes.
function MenuHotkey({ hotkey, className }: { hotkey: string; className: string }) {
  const removes = hotkey.toLowerCase() === REMOVE
  return (
    <span aria-hidden data-slot="menu-hotkey" className={cn(className, "tracking-normal")}>
      <span className="inline-block min-w-4 text-center">
        {removes && !isApplePlatform() ? "Del" : formatHotkey(hotkey)}
      </span>
    </span>
  )
}

export { MenuHotkey, entryOf, hotkeyProps, runMenuHotkey }
