import * as React from "react"
import { cn } from "./utils"

/** A part that is one element: its `data-slot`, its `pk-` recipe and the caller's props. */
export type Part<T extends keyof React.JSX.IntrinsicElements> = (props: React.ComponentProps<T>) => React.ReactElement

/** Builds a Part: `<Tag data-slot={name} className="pk-{name} {extra} {className}" />`. */
export function part<T extends keyof React.JSX.IntrinsicElements>(tag: T, name: string, extra = ""): Part<T> {
  return ({ className, ...props }: { className?: string }) =>
    React.createElement(tag, { "data-slot": name, className: cn(`pk-${name}`, extra, className), ...props })
}
