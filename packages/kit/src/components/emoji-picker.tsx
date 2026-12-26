"use client"

import * as React from "react"
import {
  defaultEmojiDataResolver,
  EmojiPicker as EmojiPickerPrimitive,
  type EmojiData,
  type EmojiDataResolver,
  type EmojiPickerListCategoryHeaderProps,
  type EmojiPickerListEmojiProps,
  type EmojiPickerListRowProps,
  useActiveEmoji,
} from "frimousse"
import { SearchIcon } from "lucide-react"
import { emojiFacts, type EmojiTable } from "../lib/emoji-table"
import { useSwapAnimation } from "../lib/presence"
import { cn } from "../lib/utils"
import { useKitLocale, useKitStrings } from "./kit-provider"

import { Spinner } from "./spinner"

const bundled: Record<string, () => Promise<{ default: unknown }>> = {
  en: () => import("../data/emoji-en.json"),
  zh: () => import("../data/emoji-zh.json"),
}

let probe: CanvasRenderingContext2D | null | undefined

/** Whether the browser draws `emoji` as one glyph in colour (frimousse's own check). */
function drawable(emoji: string) {
  if (probe === undefined) {
    try {
      probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
    } catch {
      probe = null
    }
  }
  if (!probe) return true
  const size = 2
  probe.canvas.width = size
  probe.canvas.height = size
  probe.font = `${size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif`
  probe.textBaseline = "middle"
  if (probe.measureText(emoji).width >= size * 2) return false
  probe.fillStyle = "#00f"
  probe.fillText(emoji, 0, 0)
  const blue = probe.getImageData(0, 0, size, size).data
  probe.clearRect(0, 0, size, size)
  probe.fillStyle = "#f00"
  probe.fillText(emoji, 0, 0)
  const red = probe.getImageData(0, 0, size, size).data
  probe.clearRect(0, 0, size, size)
  for (let i = 0; i < blue.length; i += 4) {
    if (blue[i] !== red[i] || blue[i + 1] !== red[i + 1] || blue[i + 2] !== red[i + 2]) return false
  }
  return true
}

let support: { version: number; flags: boolean } | undefined

/** The newest Emojibase version the browser draws, and whether it draws flags. */
function supported(emojis: EmojiData["emojis"]) {
  if (support) return support
  const first = new Map<number, string>()
  for (const emoji of emojis) if (!first.has(emoji.version)) first.set(emoji.version, emoji.emoji)
  const versions = [...first.keys()].sort((a, b) => b - a)
  const version = versions.find((v) => drawable(first.get(v)!)) ?? versions[0] ?? 0
  support = { version, flags: drawable("\u{1F1EA}\u{1F1FA}") }
  return support
}

/**
 * The kit's emoji data: Emojibase, bundled with the kit (in English and Chinese, loaded on first
 * use), so the picker works offline and asks no third party for anything. Emoji newer than the
 * browser can draw are left out, as frimousse does. Other locales fall back to frimousse's own
 * resolver, which fetches from the jsDelivr CDN.
 */
const kitEmojiDataResolver: EmojiDataResolver = async (locale, options) => {
  const load = bundled[locale]
  if (!load) return defaultEmojiDataResolver(locale, options)
  // What an emoji is stands once; each language's file has only its words for it, in the same order.
  const [table, words] = await Promise.all([import("../data/emoji.json"), load()])
  options.signal?.throwIfAborted()
  const data = words.default as Omit<EmojiData, "emojis"> & { emojis: [label: string, ...tags: string[]][] }
  const facts = emojiFacts(table.default as unknown as EmojiTable)
  const emojis = data.emojis.map(([label, ...tags], i) => ({ ...facts[i], label, tags }))
  const { version, flags } = supported(emojis)
  const max = options.emojiVersion ?? version
  return {
    locale: data.locale,
    categories: data.categories,
    skinTones: data.skinTones,
    emojis: emojis.filter((emoji) => emoji.version <= max && (!emoji.countryFlag || flags)),
  }
}

/** Ties the search box to the grid it drives (`aria-controls`, `aria-activedescendant`). */
const EmojiPickerIdContext = React.createContext<string>("")

/** A gridcell's id, from the picker's id and the emoji's code points. */
function cellId(base: string, emoji: string) {
  return `${base}-${Array.from(emoji, (c) => c.codePointAt(0)!.toString(16)).join("-")}`
}

/**
 * An emoji picker: search, a virtualized grid by category, and a footer with the emoji under the
 * pointer and a skin tone choice. Built on frimousse. The emoji data (Emojibase, in English and
 * Chinese) ships with the kit and loads on first use, so the picker works offline; it follows the
 * kit's locale, so search works in Chinese on a Chinese page. Pass `emojibaseUrl` to fetch the
 * data from your own host instead, or `resolveEmojiData` to supply it.
 */
function EmojiPicker({
  className,
  locale,
  columns = 9,
  emojibaseUrl,
  resolveEmojiData,
  ...props
}: React.ComponentProps<typeof EmojiPickerPrimitive.Root>) {
  const kitLocale = useKitLocale()
  const id = React.useId()
  return (
    <EmojiPickerIdContext.Provider value={id}>
    <EmojiPickerPrimitive.Root
      data-slot="emoji-picker"
      locale={locale ?? kitLocale}
      columns={columns}
      emojibaseUrl={emojibaseUrl}
      resolveEmojiData={resolveEmojiData ?? (emojibaseUrl ? undefined : kitEmojiDataResolver)}
      className={cn("pk-emoji-picker isolate flex h-80 w-fit flex-col overflow-hidden", className)}
      {...props}
    />
    </EmojiPickerIdContext.Provider>
  )
}

function EmojiPickerSearch({
  className,
  onFocus,
  onBlur,
  ...props
}: React.ComponentProps<typeof EmojiPickerPrimitive.Search>) {
  const t = useKitStrings()
  const id = React.useContext(EmojiPickerIdContext)
  const active = useActiveEmoji()
  return (
    <div data-slot="emoji-picker-search-wrapper" className="pk-emoji-picker-search-wrapper relative flex shrink-0 items-center">
      <SearchIcon aria-hidden className="pk-emoji-picker-search-icon pointer-events-none absolute" />
      {/* The box drives the grid: the arrow keys move the active emoji, Enter picks it. So it is a
          combobox whose popup is the grid, with the active emoji as its active descendant. */}
      <EmojiPickerPrimitive.Search
        data-slot="emoji-picker-search"
        role="combobox"
        aria-haspopup="grid"
        aria-expanded
        aria-controls={`${id}-grid`}
        aria-activedescendant={active ? cellId(id, active.emoji) : undefined}
        placeholder={t.searchEmoji}
        aria-label={t.searchEmoji}
        className={cn("pk-emoji-picker-search w-full outline-none", className)}
        onFocus={(e) => {
          onFocus?.(e)
          try {
            e.currentTarget
              .closest<HTMLElement>('[data-slot="emoji-picker"]')
              ?.toggleAttribute("data-search-focus-visible", e.currentTarget.matches(":focus-visible"))
          } catch {
            // jsdom fallback
          }
        }}
        onBlur={(e) => {
          onBlur?.(e)
          e.currentTarget
            .closest<HTMLElement>('[data-slot="emoji-picker"]')
            ?.removeAttribute("data-search-focus-visible")
        }}
        {...props}
      />
    </div>
  )
}

// frimousse counts rows and columns from 0; ARIA counts from 1. The kit shifts them by one (the
// list's lookup by row is shifted to match in EmojiPickerContent).
const fromOne = (index: unknown) => (typeof index === "number" ? index + 1 : undefined)

function EmojiPickerRow({ children, className, ...props }: EmojiPickerListRowProps) {
  return (
    <div
      data-slot="emoji-picker-row"
      className={cn("pk-emoji-picker-row scroll-my-1 px-1", className)}
      {...props}
      aria-rowindex={fromOne(props["aria-rowindex"])}
    >
      {children}
    </div>
  )
}

function EmojiPickerEmoji({ emoji, className, ...props }: EmojiPickerListEmojiProps) {
  const id = React.useContext(EmojiPickerIdContext)
  return (
    <button
      id={cellId(id, emoji.emoji)}
      data-slot="emoji-picker-emoji"
      className={cn(
        "pk-emoji-picker-emoji flex size-8 items-center justify-center outline-none",
        className
      )}
      {...props}
      aria-colindex={fromOne(props["aria-colindex"])}
    >
      {emoji.emoji}
    </button>
  )
}

function EmojiPickerCategoryHeader({ category, className, ...props }: EmojiPickerListCategoryHeaderProps) {
  return (
    <div
      data-slot="emoji-picker-category-header"
      className={cn("pk-emoji-picker-category-header", className)}
      {...props}
    >
      {category.label}
    </div>
  )
}

/** The grid, with its loading and empty states. */
function EmojiPickerContent({
  className,
  ...props
}: React.ComponentProps<typeof EmojiPickerPrimitive.Viewport>) {
  const t = useKitStrings()
  const id = React.useContext(EmojiPickerIdContext)
  // frimousse finds a row to scroll to with `[aria-rowindex="<0-based>"]`; the rows carry 1-based
  // indexes, so its lookups on the list are shifted to match.
  const listRef = React.useCallback((list: HTMLDivElement | null) => {
    if (!list) return
    list.querySelector = ((selector: string) =>
      HTMLElement.prototype.querySelector.call(
        list,
        selector.replace(/\[aria-rowindex="(\d+)"\]/g, (_, row: string) => `[aria-rowindex="${Number(row) + 1}"]`)
      )) as typeof list.querySelector
  }, [])
  return (
    <EmojiPickerPrimitive.Viewport
      data-slot="emoji-picker-viewport"
      // The search box drives the grid, so the scroller is not a second tab stop.
      tabIndex={-1}
      className={cn("pk-emoji-picker-viewport no-scrollbar relative flex-1 outline-hidden", className)}
      {...props}
    >
      <EmojiPickerPrimitive.Loading
        data-slot="emoji-picker-loading"
        className="pk-emoji-picker-loading absolute inset-0 flex items-center justify-center"
      >
        <Spinner />
      </EmojiPickerPrimitive.Loading>
      <EmojiPickerPrimitive.Empty
        data-slot="emoji-picker-empty"
        className="pk-emoji-picker-empty absolute inset-0 flex items-center justify-center"
      >
        {t.noEmojiFound}
      </EmojiPickerPrimitive.Empty>
      <EmojiPickerPrimitive.List
        ref={listRef}
        id={`${id}-grid`}
        aria-label={t.emoji}
        data-slot="emoji-picker-list"
        className="pk-emoji-picker-list pb-1 select-none"
        components={{
          Row: EmojiPickerRow,
          Emoji: EmojiPickerEmoji,
          CategoryHeader: EmojiPickerCategoryHeader,
        }}
      />
    </EmojiPickerPrimitive.Viewport>
  )
}

/**
 * The active emoji and its name. The pair sits in a box that stays, so the preview fades in when
 * the pointer or the keyboard first lands on an emoji and when it leaves, instead of popping.
 */
function EmojiPickerPreview({ emoji }: { emoji?: { emoji: string; label: string } }) {
  const ref = React.useRef<HTMLSpanElement>(null)
  useSwapAnimation(ref, !!emoji)
  return (
    <span ref={ref} className="flex min-w-0 items-center gap-[inherit]">
      {emoji ? (
        <>
          <span className="pk-emoji-picker-footer-emoji flex size-7 shrink-0 items-center justify-center text-lg">
            {emoji.emoji}
          </span>
          <span className="pk-emoji-picker-footer-label min-w-0 truncate" title={emoji.label}>
            {emoji.label}
          </span>
        </>
      ) : null}
    </span>
  )
}

/** The emoji under the pointer or keyboard, and the skin tone selector. */
function EmojiPickerFooter({ className, ...props }: React.ComponentProps<"div">) {
  const t = useKitStrings()
  return (
    <div
      data-slot="emoji-picker-footer"
      className={cn("pk-emoji-picker-footer flex w-full max-w-(--frimousse-viewport-width) min-w-0 items-center", className)}
      {...props}
    >
      <EmojiPickerPrimitive.ActiveEmoji>
        {({ emoji }) => <EmojiPickerPreview emoji={emoji} />}
      </EmojiPickerPrimitive.ActiveEmoji>
      <EmojiPickerPrimitive.SkinToneSelector
        data-slot="emoji-picker-skin-tone"
        aria-label={t.skinTone}
        className="pk-emoji-picker-skin-tone ms-auto flex size-7 shrink-0 items-center justify-center outline-none"
      />
    </div>
  )
}

export { EmojiPicker, EmojiPickerSearch, EmojiPickerContent, EmojiPickerFooter }
