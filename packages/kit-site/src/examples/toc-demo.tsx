"use client"

import * as React from "react"

import { Toc, TocItem, TocLink, TocList, TocTitle } from "@prismshadow/penguin-kit"

const sections = [
  { id: "toc-demo-install", title: "Install", level: 2 },
  { id: "toc-demo-configure", title: "Configure", level: 2 },
  { id: "toc-demo-models", title: "Models", level: 3 },
  { id: "toc-demo-machines", title: "Machines", level: 3 },
  { id: "toc-demo-run", title: "Run your first session", level: 2 },
] as const

export function TocDemo() {
  const scroller = React.useRef<HTMLDivElement>(null)
  const container = React.useCallback(() => scroller.current, [])
  return (
    <div className="flex h-72 w-full max-w-xl gap-6">
      <div ref={scroller} tabIndex={0} className="flex-1 overflow-y-auto rounded-lg border p-4 text-sm outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
        {sections.map((section) => (
          <section key={section.id} className="flex flex-col gap-2 pb-16">
            <h3 id={section.id} className="font-semibold">
              {section.title}
            </h3>
            <p className="text-muted-foreground">
              Scroll this panel: the contents beside it follow the section you are reading.
            </p>
          </section>
        ))}
      </div>
      <Toc container={container} offset={24} className="w-40 shrink-0">
        <TocTitle />
        <TocList>
          {sections.map((section) => (
            <TocItem key={section.id} level={section.level}>
              <TocLink href={`#${section.id}`}>{section.title}</TocLink>
            </TocItem>
          ))}
        </TocList>
      </Toc>
    </div>
  )
}
