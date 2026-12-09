"use client"

import * as React from "react"
import {
  EmojiPicker as EmojiPickerPrimitive,
  type EmojiPickerListCategoryHeaderProps,
  type EmojiPickerListEmojiProps,
  type EmojiPickerListRowProps,
} from "frimousse"
import { SearchIcon } from "lucide-react"
import { cn } from "../lib/utils"
import { useKitLocale, useKitStrings } from "./kit-provider"

import { Spinner } from "./spinner"

/**
 * An emoji picker: search, a virtualized grid by category, and a footer with the emoji under the
 * pointer and a skin tone choice. Built on frimousse. The emoji data (Emojibase) is fetched once
 * and cached; it follows the kit's locale, so search works in Chinese on a Chinese page.
 */
function EmojiPicker({
  className,
  locale,
  columns = 9,
  ...props
}: React.ComponentProps<typeof EmojiPickerPrimitive.Root>) {
  const kitLocale = useKitLocale()
  return (
    <EmojiPickerPrimitive.Root
      data-slot="emoji-picker"
      locale={locale ?? kitLocale}
      columns={columns}
      className={cn("pk-emoji-picker isolate flex h-80 w-fit flex-col overflow-hidden", className)}
      {...props}
    />
  )
}

function EmojiPickerSearch({
  className,
  ...props
}: React.ComponentProps<typeof EmojiPickerPrimitive.Search>) {
  const t = useKitStrings()
  return (
    <div data-slot="emoji-picker-search-wrapper" className="pk-emoji-picker-search-wrapper relative flex shrink-0 items-center">
      <SearchIcon aria-hidden className="pk-emoji-picker-search-icon pointer-events-none absolute" />
      <EmojiPickerPrimitive.Search
        data-slot="emoji-picker-search"
        placeholder={t.searchEmoji}
        aria-label={t.searchEmoji}
        className={cn("pk-emoji-picker-search w-full outline-none", className)}
        {...props}
      />
    </div>
  )
}

function EmojiPickerRow({ children, className, ...props }: EmojiPickerListRowProps) {
  return (
    <div data-slot="emoji-picker-row" className={cn("pk-emoji-picker-row scroll-my-1 px-1", className)} {...props}>
      {children}
    </div>
  )
}

function EmojiPickerEmoji({ emoji, className, ...props }: EmojiPickerListEmojiProps) {
  return (
    <button
      data-slot="emoji-picker-emoji"
      className={cn(
        "pk-emoji-picker-emoji flex size-8 items-center justify-center outline-none",
        className
      )}
      {...props}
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
  return (
    <EmojiPickerPrimitive.Viewport
      data-slot="emoji-picker-viewport"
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
        {({ emoji }) =>
          emoji ? (
            <>
              <span className="pk-emoji-picker-footer-emoji flex size-7 shrink-0 items-center justify-center text-lg">
                {emoji.emoji}
              </span>
              <span className="pk-emoji-picker-footer-label min-w-0 truncate" title={emoji.label}>
                {emoji.label}
              </span>
            </>
          ) : null
        }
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
