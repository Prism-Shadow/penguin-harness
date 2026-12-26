"use client"

import * as React from "react"
import { BoxIcon, ChevronDownIcon } from "lucide-react"
import { useShown } from "../lib/controlled"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { BRAND_GROUND } from "../lib/brand-ground"
import { cn } from "../lib/utils"

import { Button } from "./button"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "./command"
import { useKitStrings } from "./kit-provider"
import { Popover, PopoverContent, PopoverTrigger } from "./popover"

type ModelSelectorContextValue = {
  value: string | undefined
  select: (value: string) => void
}

const ModelSelectorContext = React.createContext<ModelSelectorContextValue | null>(null)


type ModelSelectorStateProps = {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

function useModelSelectorState({
  value: valueProp,
  defaultValue,
  onValueChange,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
}: ModelSelectorStateProps) {
  const [innerValue, setInnerValue] = React.useState(defaultValue)
  const [innerOpen, setInnerOpen] = React.useState(defaultOpen)
  const value = useShown(valueProp ?? undefined, innerValue, defaultValue)
  const open = openProp ?? innerOpen
  const setOpen = React.useCallback(
    (next: boolean) => {
      if (openProp === undefined) setInnerOpen(next)
      onOpenChange?.(next)
    },
    [openProp, onOpenChange]
  )
  const select = React.useCallback(
    (next: string) => {
      if (valueProp == null) setInnerValue(next)
      onValueChange?.(next)
      setOpen(false)
    },
    [valueProp, onValueChange, setOpen]
  )
  const context = React.useMemo(() => ({ value, select }), [value, select])
  return { open, setOpen, context }
}

/**
 * The model picker: a trigger that shows the chosen model, and a searchable list of models
 * grouped by provider. Popover + Command underneath; the value is the chosen item's `value`.
 * For a picker with no trigger, opened from a shortcut, use `ModelSelectorDialog`.
 */
function ModelSelector({
  value,
  defaultValue,
  onValueChange,
  open: openProp,
  defaultOpen,
  onOpenChange,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Popover>, "open" | "defaultOpen" | "onOpenChange"> &
  ModelSelectorStateProps) {
  const { open, setOpen, context } = useModelSelectorState({
    value,
    defaultValue,
    onValueChange,
    open: openProp,
    defaultOpen,
    onOpenChange,
  })
  return (
    <ModelSelectorContext.Provider value={context}>
      <Popover open={open} onOpenChange={(next) => setOpen(next)} {...props}>
        {children}
      </Popover>
    </ModelSelectorContext.Provider>
  )
}

/**
 * The picker as a command palette in a dialog, with no trigger: open it from a shortcut or a
 * menu with `open` / `onOpenChange`. It takes ModelSelector's value props and the same
 * children (`ModelSelectorInput`, `ModelSelectorList`, …), and `title` names the dialog.
 */
function ModelSelectorDialog({
  value,
  defaultValue,
  onValueChange,
  open: openProp,
  defaultOpen,
  onOpenChange,
  title,
  description,
  children,
  ...props
}: Omit<React.ComponentProps<typeof CommandDialog>, "open" | "defaultOpen" | "onOpenChange"> &
  ModelSelectorStateProps) {
  const t = useKitStrings()
  const { open, setOpen, context } = useModelSelectorState({
    value,
    defaultValue,
    onValueChange,
    open: openProp,
    defaultOpen,
    onOpenChange,
  })
  return (
    <ModelSelectorContext.Provider value={context}>
      <CommandDialog
        open={open}
        onOpenChange={(next) => setOpen(next)}
        title={title ?? t.chooseModel}
        description={description ?? t.chooseModelDescription}
        {...props}
      >
        {children}
      </CommandDialog>
    </ModelSelectorContext.Provider>
  )
}

/**
 * The trigger: the chosen model's logo and name, then a caret. Its default look is a quiet
 * toolbar button that fits a PromptInputFooter; pass `variant="outline"` for a form field. Its
 * name is what it shows, then ", model" (the kit string `modelSuffix`): the visible name comes
 * first, so a voice user can say it. Do not replace it with an `aria-label` like "Model: GPT-5".
 */
function ModelSelectorTrigger({
  className,
  children,
  variant = "ghost",
  size = "sm",
  caret = true,
  ...props
}: React.ComponentProps<typeof PopoverTrigger> &
  Pick<React.ComponentProps<typeof Button>, "variant" | "size"> & {
    /** `false` where the name alone says it opens, as in the message box's row. */
    caret?: boolean
  }) {
  const t = useKitStrings()
  return (
    <PopoverTrigger
      data-slot="model-selector-trigger"
      data-variant={variant}
      data-size={size}
      render={<Button variant={variant} size={size} />}
      className={cn("pk-model-selector-trigger min-w-0", className)}
      {...props}
    >
      {children}
      <span className="sr-only">{t.modelSuffix}</span>
      {caret && <ChevronDownIcon data-slot="model-selector-caret" className={cn("pk-model-selector-caret", variant === "outline" || variant === "field" ? "size-4" : "size-3.5")} />}
    </PopoverTrigger>
  )
}

/**
 * The popup: a Command with the search box and the list. `title` is its accessible name
 * ("Choose a model" by default).
 */
function ModelSelectorContent({
  className,
  children,
  align = "start",
  side = "top",
  title,
  commandProps,
  ...props
}: Omit<React.ComponentProps<typeof PopoverContent>, "title"> & {
  title?: string
  commandProps?: React.ComponentProps<typeof Command>
}) {
  const t = useKitStrings()
  return (
    <PopoverContent
      data-slot="model-selector-content"
      aria-label={props["aria-labelledby"] ? undefined : (title ?? t.chooseModel)}
      align={align}
      side={side}
      className={cn("pk-model-selector-content p-0", className)}
      {...props}
    >
      <Command {...commandProps}>{children}</Command>
    </PopoverContent>
  )
}

/** The search box. Its name is "Search models" unless you give it one; the placeholder is not a name. */
function ModelSelectorInput({
  placeholder,
  ...props
}: React.ComponentProps<typeof CommandInput>) {
  const t = useKitStrings()
  return (
    <CommandInput
      data-slot="model-selector-input"
      placeholder={placeholder ?? t.searchModels}
      aria-label={props["aria-labelledby"] ? undefined : t.searchModels}
      {...props}
    />
  )
}

function ModelSelectorList({
  className,
  label,
  "aria-label": ariaLabel,
  ...props
}: React.ComponentProps<typeof CommandList>) {
  const t = useKitStrings()
  // Named for what it lists, never cmdk's default "Suggestions".
  return (
    <CommandList
      data-slot="model-selector-list"
      label={label ?? ariaLabel ?? t.chooseModel}
      className={cn("pk-model-selector-list", className)}
      {...props}
    />
  )
}

function ModelSelectorEmpty({ children, ...props }: React.ComponentProps<typeof CommandEmpty>) {
  const t = useKitStrings()
  return (
    <CommandEmpty data-slot="model-selector-empty" {...props}>
      {children ?? t.noModelsFound}
    </CommandEmpty>
  )
}

function ModelSelectorGroup(props: React.ComponentProps<typeof CommandGroup>) {
  return <CommandGroup data-slot="model-selector-group" {...props} />
}

function ModelSelectorSeparator(props: React.ComponentProps<typeof CommandSeparator>) {
  return <CommandSeparator data-slot="model-selector-separator" {...props} />
}

/** One model. Choosing it sets the selector's value to `value` and closes the list. */
function ModelSelectorItem({
  value,
  onSelect,
  className,
  ...props
}: React.ComponentProps<typeof CommandItem> & { value: string }) {
  const context = React.useContext(ModelSelectorContext)
  return (
    <CommandItem
      data-slot="model-selector-item"
      value={value}
      data-checked={context ? context.value === value : undefined}
      onSelect={(selected) => {
        onSelect?.(selected)
        context?.select(value)
      }}
      className={cn("pk-model-selector-item", className)}
      {...props}
    />
  )
}

function ModelSelectorShortcut(props: React.ComponentProps<typeof CommandShortcut>) {
  return <CommandShortcut data-slot="model-selector-shortcut" {...props} />
}

/** A one-path logo in a 24 by 24 box, as Simple Icons draws them; without `color` it takes the text's. */
interface ModelSelectorLogoMark {
  path: string
  color?: string | null
}

/**
 * A provider's mark. Pass the logo as `src`, as `mark` (the path of a one-colour logo) or as
 * children (an SVG of your brand set); with none it draws one generic provider glyph (a box), the same for every provider without a
 * mark, and never a letter from the name. `variant="tile"` is an app icon's shape at 18px, for a row
 * of a list; `ink` is the mark alone, as large as the words it stands among; `plain` is the mark alone
 * in its own colour, for a list or a heading on the page, where its size is set with `className`.
 */
function ModelSelectorLogo({
  provider,
  src,
  mark,
  variant = "default",
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & {
  provider: string
  src?: string
  mark?: ModelSelectorLogoMark | null
  variant?: "default" | "tile" | "ink" | "plain"
}) {
  return (
    <span
      data-slot="model-selector-logo"
      data-provider={provider}
      aria-hidden="true"
      className={cn(
        "pk-model-selector-logo flex shrink-0 items-center justify-center overflow-hidden",
        variant === "tile" && [BRAND_GROUND, "size-4.5 [&_svg]:size-3 [&>img]:object-cover"],
        variant === "plain" && "rounded-none bg-transparent [&_svg]:size-full",
        variant === "ink" && "size-[1.15em] rounded-none bg-transparent text-current [&_svg]:size-full",
        className
      )}
      {...props}
    >
      {children ??
        (src ? (
          <img src={src} alt="" className="size-full object-contain" />
        ) : mark ? (
          <svg viewBox="0 0 24 24" fill={mark.color ?? "currentColor"}>
            <path d={mark.path} />
          </svg>
        ) : (
          <BoxIcon data-slot="model-selector-logo-glyph" />
        ))}
    </span>
  )
}

/** Several provider marks, overlapping: a model served by more than one provider. */
function ModelSelectorLogoGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="model-selector-logo-group"
      className={cn("pk-model-selector-logo-group flex shrink-0 items-center", className)}
      {...props}
    />
  )
}

// It takes its content width (basis auto), so a button sized to the name never cuts it by a
// rounding error. With `wrap` it is cut only when the row cannot hold the name and one badge.
/**
 * A model's name on one line, with an ellipsis and its full text as a title when it is cut.
 *
 * With `wrap` (an option row in a picker, where two models may share a long prefix) the
 * `ModelSelectorItemId` gives way first, then the badges from the end, and the name last. It never
 * wraps; the prop keeps its name for compatibility.
 */
function ModelSelectorName({
  className,
  ref,
  wrap = false,
  ...props
}: React.ComponentProps<"span"> & { wrap?: boolean }) {
  const titleRef = useOverflowTitle<HTMLSpanElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <span
      ref={composedRef}
      data-slot="model-selector-name"
      data-wrap={wrap ? "" : undefined}
      className={cn(
        "pk-model-selector-name min-w-0 truncate text-left",
        wrap ? "shrink" : "flex-auto",
        className
      )}
      {...props}
    />
  )
}

/**
 * The model's upstream id after its name, in the mono face: the first thing on an option row to
 * give way. It is cut with an ellipsis (its full text as a title), and hidden when next to nothing
 * of it fits.
 */
function ModelSelectorItemId({ className, ref, children, ...props }: React.ComponentProps<"span">) {
  const titleRef = useOverflowTitle<HTMLSpanElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <span
      data-slot="model-selector-item-id"
      className={cn("pk-model-selector-item-id min-w-0 flex-[1_1_0] text-left", className)}
      {...props}
    >
      <span ref={composedRef}>
        {children}
      </span>
    </span>
  )
}

/**
 * An option's capability badges, after its name (and id), on one line: when the row is short of
 * room they collapse from the end, whole badges at a time, and the first one stays. A row with
 * badges keeps the one-line pitch of a row without.
 */
function ModelSelectorBadges({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="model-selector-badges"
      className={cn("pk-model-selector-badges flex items-center", className)}
      {...props}
    />
  )
}

export {
  ModelSelector,
  ModelSelectorTrigger,
  ModelSelectorContent,
  ModelSelectorDialog,
  ModelSelectorInput,
  ModelSelectorList,
  ModelSelectorEmpty,
  ModelSelectorGroup,
  ModelSelectorSeparator,
  ModelSelectorItem,
  ModelSelectorShortcut,
  ModelSelectorLogo,
  ModelSelectorLogoGroup,
  ModelSelectorName,
  ModelSelectorItemId,
  ModelSelectorBadges,
}
