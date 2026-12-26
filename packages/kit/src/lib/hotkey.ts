export function isApplePlatform() {
  if (typeof navigator === "undefined") return false
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent)
}

const APPLE: Record<string, string> = { mod: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧" }
const OTHER: Record<string, string> = { mod: "Ctrl", ctrl: "Ctrl", alt: "Alt", shift: "Shift" }
const NAMED: Record<string, string> = {
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  enter: "↵",
  backspace: "⌫",
  delete: "⌦",
  escape: "Esc",
  space: "Space",
  tab: "Tab",
}

/**
 * The keys of a hotkey string (`"mod+shift+k"`) as they are printed on this platform:
 * `["⌘", "⇧", "K"]` on Apple devices, `["Ctrl", "Shift", "K"]` elsewhere. `mod` is ⌘ on Apple
 * devices and Ctrl elsewhere.
 */
export function formatHotkey(value: string, { apple = isApplePlatform() }: { apple?: boolean } = {}) {
  if (!value) return []
  return value.split("+").map((part) => {
    const key = part.toLowerCase()
    if (key in APPLE) return (apple ? APPLE : OTHER)[key]
    if (key in NAMED) return NAMED[key]
    return key.length === 1 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1)
  })
}
