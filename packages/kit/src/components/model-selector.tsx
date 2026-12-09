"use client"

import * as React from "react"
import { ChevronDownIcon } from "lucide-react"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"

import { Button } from "./button"
import {
  Command,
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

function useModelSelector() {
  const context = React.useContext(ModelSelectorContext)
  if (!context) throw new Error("ModelSelector parts must be used within a ModelSelector.")
  return context
}

/**
 * The model picker: a trigger that shows the chosen model, and a searchable list of models
 * grouped by provider. Popover + Command underneath; the value is the chosen item's `value`.
 */
function ModelSelector({
  value: valueProp,
  defaultValue,
  onValueChange,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Popover>, "open" | "defaultOpen" | "onOpenChange"> & {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [innerValue, setInnerValue] = React.useState(defaultValue)
  const [innerOpen, setInnerOpen] = React.useState(defaultOpen)
  const value = valueProp ?? innerValue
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
      if (valueProp === undefined) setInnerValue(next)
      onValueChange?.(next)
      setOpen(false)
    },
    [valueProp, onValueChange, setOpen]
  )
  const context = React.useMemo(() => ({ value, select }), [value, select])
  return (
    <ModelSelectorContext.Provider value={context}>
      <Popover open={open} onOpenChange={(next) => setOpen(next)} {...props}>
        {children}
      </Popover>
    </ModelSelectorContext.Provider>
  )
}

/**
 * The trigger: the chosen model's logo and name, then a caret. Its default look is a quiet
 * toolbar button that fits a PromptInputFooter; pass `variant="outline"` for a form field.
 */
function ModelSelectorTrigger({
  className,
  children,
  variant = "ghost",
  size = "sm",
  ...props
}: React.ComponentProps<typeof PopoverTrigger> &
  Pick<React.ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <PopoverTrigger
      data-slot="model-selector-trigger"
      render={<Button variant={variant} size={size} />}
      className={cn("pk-model-selector-trigger min-w-0 max-w-full", className)}
      {...props}
    >
      {children}
      <ChevronDownIcon data-slot="model-selector-caret" className="pk-model-selector-caret" />
    </PopoverTrigger>
  )
}

/** The popup: a Command with the search box and the list. */
function ModelSelectorContent({
  className,
  children,
  align = "start",
  side = "top",
  commandProps,
  ...props
}: React.ComponentProps<typeof PopoverContent> & {
  commandProps?: React.ComponentProps<typeof Command>
}) {
  return (
    <PopoverContent
      data-slot="model-selector-content"
      align={align}
      side={side}
      className={cn("pk-model-selector-content p-0", className)}
      {...props}
    >
      <Command {...commandProps}>{children}</Command>
    </PopoverContent>
  )
}

function ModelSelectorInput({
  placeholder,
  ...props
}: React.ComponentProps<typeof CommandInput>) {
  const t = useKitStrings()
  return (
    <CommandInput
      data-slot="model-selector-input"
      placeholder={placeholder ?? t.searchModels}
      {...props}
    />
  )
}

function ModelSelectorList({ className, ...props }: React.ComponentProps<typeof CommandList>) {
  return (
    <CommandList
      data-slot="model-selector-list"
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
  const context = useModelSelector()
  return (
    <CommandItem
      data-slot="model-selector-item"
      value={value}
      data-checked={context.value === value}
      onSelect={(selected) => {
        onSelect?.(selected)
        context.select(value)
      }}
      className={cn("pk-model-selector-item", className)}
      {...props}
    />
  )
}

function ModelSelectorShortcut(props: React.ComponentProps<typeof CommandShortcut>) {
  return <CommandShortcut data-slot="model-selector-shortcut" {...props} />
}

/**
 * A provider's mark. Pass the logo as `src` or as children (an SVG of your brand set); with
 * neither it draws the provider's initial, so a missing logo never leaves a hole.
 */
function ModelSelectorLogo({
  provider,
  src,
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { provider: string; src?: string }) {
  return (
    <span
      data-slot="model-selector-logo"
      data-provider={provider}
      aria-hidden="true"
      className={cn("pk-model-selector-logo flex shrink-0 items-center justify-center overflow-hidden", className)}
      {...props}
    >
      {children ?? (src ? <img src={src} alt="" className="size-full object-contain" /> : provider.slice(0, 1).toUpperCase())}
    </span>
  )
}

/** A model's name. One line, an ellipsis and its full text as a title when it is cut. */
function ModelSelectorName({ className, ref, ...props }: React.ComponentProps<"span">) {
  const titleRef = useOverflowTitle<HTMLSpanElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <span
      ref={composedRef}
      data-slot="model-selector-name"
      className={cn("pk-model-selector-name min-w-0 flex-1 truncate text-left", className)}
      {...props}
    />
  )
}

export {
  ModelSelector,
  ModelSelectorTrigger,
  ModelSelectorContent,
  ModelSelectorInput,
  ModelSelectorList,
  ModelSelectorEmpty,
  ModelSelectorGroup,
  ModelSelectorSeparator,
  ModelSelectorItem,
  ModelSelectorShortcut,
  ModelSelectorLogo,
  ModelSelectorName,
}
