"use client"

import * as React from "react"
import { PlusIcon } from "lucide-react"
import { cn } from "../lib/utils"
import { Button } from "./button"
import { RadioGroup, RadioGroupItem } from "./radio-group"
import { Spinner } from "./spinner"

/** In a PictureChoice the id its radio is named by; in a PictureChoiceAdd, which its words name, whether it is busy. */
const PictureChoiceContext = React.createContext<{ id: string } | { busy: boolean }>({ busy: false })

/**
 * A choice made by its picture: a theme, light or dark, a typeface. One radio group, so it is one
 * tab stop and the arrow keys move the choice. The chosen one is told by its picture's ring and by
 * the weight of its name, never by colour alone.
 */
function PictureChoices<Value extends string>({
  onValueChange,
  className,
  ...props
}: Omit<React.ComponentProps<typeof RadioGroup>, "value" | "defaultValue" | "onValueChange"> & {
  value?: Value
  defaultValue?: Value
  onValueChange?: (value: Value) => void
}) {
  return (
    <RadioGroup
      data-slot="picture-choices"
      onValueChange={(next) => onValueChange?.(next as Value)}
      className={cn("gap-3", className)}
      {...props}
    />
  )
}

/**
 * One option: a `PictureChoiceMedia` and a `PictureChoiceLabel`. The radio covers the whole option
 * and is not drawn.
 */
function PictureChoice({
  className,
  children,
  value,
  disabled,
  ...props
}: React.ComponentProps<"label"> & Pick<React.ComponentProps<typeof RadioGroupItem>, "value" | "disabled">) {
  const id = React.useId()
  return (
    <PictureChoiceContext.Provider value={React.useMemo(() => ({ id }), [id])}>
      <label
        data-slot="picture-choice"
        className={cn("group/picture relative isolate flex min-w-0 flex-col items-center gap-2 text-center text-sm", className)}
        {...props}
      >
        <RadioGroupItem
          value={value}
          disabled={disabled}
          aria-labelledby={id}
          className="absolute inset-0 z-raised aspect-auto size-full rounded-lg opacity-0 after:hidden disabled:opacity-0"
        />
        {children}
      </label>
    </PictureChoiceContext.Provider>
  )
}

/**
 * The picture, which says nothing the label does not. Give it a height or a ratio with `className`.
 * In a PictureChoiceAdd it is an empty one with a plus, or a spinner while that is `busy`.
 */
function PictureChoiceMedia({ className, children, ...props }: React.ComponentProps<"span">) {
  const context = React.useContext(PictureChoiceContext)
  const add = "busy" in context
  return (
    <span
      aria-hidden
      data-slot="picture-choice-media"
      className={cn(add ? "pk-picture-choice-empty" : "pk-picture-choice-media", "w-full rounded-lg", className)}
      {...props}
    >
      {children ?? (add && (context.busy ? <Spinner /> : <PlusIcon className="size-5" />))}
    </span>
  )
}

/** The option's name, and what names the radio. A PictureChoiceNote goes inside it. */
function PictureChoiceLabel({ className, ...props }: React.ComponentProps<"span">) {
  const context = React.useContext(PictureChoiceContext)
  return (
    <span
      id={"id" in context ? context.id : undefined}
      data-slot="picture-choice-label"
      // It may be a little wider than the picture: no word breaks for a letter.
      className={cn(
        "-mx-1 self-stretch text-muted-foreground wrap-break-word peer-data-checked:font-medium peer-data-checked:text-foreground",
        className
      )}
      {...props}
    />
  )
}

/** A quieter line under the name: the typeface a theme brings. */
function PictureChoiceNote({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="picture-choice-note"
      className={cn("block text-xs font-normal text-muted-foreground", className)}
      {...props}
    />
  )
}

/** After the last choice, the way to one that is not among them: a button drawn as an empty picture. */
function PictureChoiceAdd({
  busy = false,
  className,
  ...props
}: React.ComponentProps<typeof Button> & {
  /** What it asked for is on its way: a spinner stands in the picture. */
  busy?: boolean
}) {
  return (
    <PictureChoiceContext.Provider value={React.useMemo(() => ({ busy }), [busy])}>
      {/* ui-allow hand-resized: the picture is the button, from edge to edge, as the choices beside it are */}
      <Button
        variant="ghost"
        data-slot="picture-choice-add"
        className={cn(
          "group/picture h-auto w-full min-w-0 flex-col gap-2 self-start border-0 p-0 font-normal whitespace-normal text-muted-foreground outline-none hover:bg-transparent aria-expanded:bg-transparent",
          className
        )}
        {...props}
      />
    </PictureChoiceContext.Provider>
  )
}

export {
  PictureChoices,
  PictureChoice,
  PictureChoiceMedia,
  PictureChoiceLabel,
  PictureChoiceNote,
  PictureChoiceAdd,
}
