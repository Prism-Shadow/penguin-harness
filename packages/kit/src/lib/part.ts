import * as React from "react"
import { cn } from "./utils"

export type Of<P> = (props: P) => React.ReactElement
/** A part that is one element: its `data-slot`, its `pk-` recipe and the caller's props. */
export type Part<T extends keyof React.JSX.IntrinsicElements> = Of<React.ComponentProps<T>>

/*
 * Builds a part from its recipe class: `<Tag data-slot={recipe minus "pk-"} className="{recipe}
 * {extra} {className}" />`. For a component as the tag, name its props at the constant (`const DialogTitle: Of<Title.Props> =
 * part(Title, …)`): the declarations then hold the name, not all of the type.
 * The recipe is passed whole, never built as `pk-${name}`: the web build's dead-class scanner reads
 * class names from the bundle's string literals.
 */
export function part<T extends keyof React.JSX.IntrinsicElements>(tag: T, recipe: `pk-${string}`, extra?: string): Part<T>
export function part<P>(tag: React.ElementType, recipe: `pk-${string}`, extra?: string): Of<P>
export function part(tag: React.ElementType, recipe: string, extra = "") {
  const slot = recipe.slice(3)
  return ({ className, ...props }: { className?: string }) =>
    React.createElement(tag, { "data-slot": slot, className: cn(recipe, extra, className), ...props })
}

// A part that only gives a component its `data-slot`.
export function slotted<P>(tag: React.ElementType, slot: string): Of<P> {
  return (props) => React.createElement(tag, { "data-slot": slot, ...props })
}
