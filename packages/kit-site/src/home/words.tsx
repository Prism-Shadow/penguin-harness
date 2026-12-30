import * as React from "react"
import { cn } from "@prismshadow/penguin-kit"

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

/** The sentence that an Agent's page was made with, and what the page is made of. */
export function Asked({ say, app, className }: { say: string; app: AppName; className?: string }) {
  return (
    <div className={cn("grid grid-cols-1 items-end gap-x-12 gap-y-6 @5xl/page:grid-cols-[1fr_auto]", className)}>
      <h2 className="max-w-4xl font-heading text-3xl leading-tight font-semibold tracking-tight text-pretty @3xl/page:text-5xl @3xl/page:leading-[1.2]">{say}</h2>
      <MadeOf app={app} className="@5xl/page:max-w-md" />
    </div>
  )
}
