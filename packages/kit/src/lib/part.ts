import * as React from "react"
import { cn } from "./utils"

/** A part that is one element: its `data-slot`, its `pk-` recipe and the caller's props. */
export type Part<T extends keyof React.JSX.IntrinsicElements> = (props: React.ComponentProps<T>) => React.ReactElement

/**
 * Builds a Part from its recipe class: `<Tag data-slot={recipe minus "pk-"} className="{recipe}
 * {extra} {className}" />`. The recipe is passed whole (`part("div", "pk-inset-group")`), never
 * built as `pk-${name}`: the web build's dead-class scanner reads class names from the bundle's
 * string literals, and a template would hide every recipe behind a bare "pk-" prefix.
 */
export function part<T extends keyof React.JSX.IntrinsicElements>(tag: T, recipe: `pk-${string}`, extra = ""): Part<T> {
  const slot = recipe.slice(3)
  return ({ className, ...props }: { className?: string }) =>
    React.createElement(tag, { "data-slot": slot, className: cn(recipe, extra, className), ...props })
}
