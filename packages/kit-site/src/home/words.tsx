import * as React from "react"
import { Bubble, BubbleContent, cn } from "@prismshadow/penguin-kit"

import type { AppName } from "./app-lines"
import { MadeOf } from "./made-of"

/** A line of display type breaks where a phrase ends ("|"), never inside a word. */
export function Title({ children, className }: { children: string; className?: string }) {
  return (
    <h2 className={cn("font-heading text-5xl leading-[1.1] font-semibold tracking-tighter text-balance wrap-break-word break-keep @max-xs/page:text-4xl @3xl/page:text-7xl", className)}>
      {children.split("|").map((part, i) => (
        <React.Fragment key={part}>
          {i ? <wbr /> : null}
          {part}
        </React.Fragment>
      ))}
    </h2>
  )
}

/** What is said of one app: for whom, what it shows of the kit, and what it is made of. */
export const Words = React.memo(function Words({ title, text, app, wide, className }: { title: string; text?: string; app: AppName; wide?: boolean; className?: string }) {
  return (
    <div className={cn("grid grid-cols-1 items-end gap-x-12 gap-y-5", wide && "@5xl/page:grid-cols-[1fr_auto]", className)}>
      <Title>{title}</Title>
      <div className={cn("grid grid-cols-1 gap-y-4", wide && "@5xl/page:max-w-md")}>
        {text ? <p className="text-lg text-pretty">{text}</p> : null}
        <MadeOf app={app} />
      </div>
    </div>
  )
})

/** The sentence that an Agent's page was made with, as it was said, and what the page is made of. On the first screen it stands under the title. */
export function Asked({ children, app, first, className }: { children: string; app: AppName; first?: boolean; className?: string }) {
  return (
    <div className={cn("grid grid-cols-1 items-end gap-x-12", first ? "gap-y-4" : "gap-y-6 @5xl/page:grid-cols-[1fr_auto]", className)}>
      <Bubble variant="muted" className="max-w-4xl">
        <BubbleContent render={first ? <p /> : <h2 />} className={cn("break-keep wrap-anywhere", first ? "text-lg [@media(height>=50rem)]:@6xl/page:px-5 [@media(height>=50rem)]:@6xl/page:py-4 [@media(height>=50rem)]:@6xl/page:text-2xl" : "px-6 py-5 text-2xl font-medium tracking-tight @3xl/page:px-9 @3xl/page:py-7 @3xl/page:text-4xl @3xl/page:leading-snug")}>
          {children}
        </BubbleContent>
      </Bubble>
      <MadeOf app={app} />
    </div>
  )
}
