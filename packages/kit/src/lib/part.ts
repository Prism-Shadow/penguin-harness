import * as React from "react"
import { cn } from "./utils"

export type Of<P> = (props: P) => React.ReactElement
/** A part that is one element: its `data-slot`, its `pk-` recipe and the caller's props. */
export type Part<T extends keyof React.JSX.IntrinsicElements> = Of<React.ComponentProps<T>>

type Fixed = Record<string, string | number | boolean>

/* Builds a part from its recipe class: `<Tag data-slot={recipe minus "pk-"} className="{recipe} {extra}
   {className}" />`. `fixed` are attributes it always has. For a component as the tag, name its props at
   the constant (`const DialogTitle: Of<Title.Props> = part(Title, …)`), so that the declarations hold
   the name and not all of the type. The recipe is passed whole: the web build's dead-class scanner
   reads class names from string literals. */
export function part<T extends keyof React.JSX.IntrinsicElements>(tag: T, recipe: `pk-${string}`, extra?: string, fixed?: Fixed): Part<T>
export function part<P>(tag: React.ElementType, recipe: `pk-${string}`, extra?: string, fixed?: Fixed): Of<P>
export function part(tag: React.ElementType, recipe: string, extra = "", fixed: Fixed = {}) {
  const slot = recipe.slice(3)
  return ({ className, ...props }: { className?: string }) =>
    React.createElement(tag, { "data-slot": slot, ...fixed, className: cn(recipe, extra, className), ...props })
}

// A part without a recipe: it gives a component its `data-slot`, and utilities where it has some.
export function slotted<T extends keyof React.JSX.IntrinsicElements>(tag: T, slot: string, classes?: string): Part<T>
export function slotted<P>(tag: React.ElementType, slot: string, classes?: string): Of<P>
export function slotted(tag: React.ElementType, slot: string, classes?: string): Of<object> {
  if (classes === undefined) return (props) => React.createElement(tag, { "data-slot": slot, ...props })
  return (props) => {
    const { className, ...rest }: { className?: string } = props
    return React.createElement(tag, { "data-slot": slot, className: cn(classes, className), ...rest })
  }
}
