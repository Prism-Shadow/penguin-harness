# Toc

A page’s table of contents that follows the section being read.

Import from `@prismshadow/penguin-kit`: `Toc`, `TocTitle`, `TocList`, `TocItem`, `TocLink`.

## Props

- **Toc** `value?: string`, `defaultValue?: string`, `onValueChange?: (id: string | null) => void`, `offset?: number`, `container?: () => HTMLElement | null | undefined`
- **TocItem** `level?: 2 | 3 | 4`

## Usage

```tsx
import { Toc, TocItem, TocLink, TocList, TocTitle } from "@prismshadow/penguin-kit"
```

```tsx
<Toc>
  <TocTitle />
  <TocList>
    <TocItem>
      <TocLink href="#install">Install</TocLink>
    </TocItem>
    <TocItem level={3}>
      <TocLink href="#models">Models</TocLink>
    </TocItem>
  </TocList>
</Toc>
```

`TocTitle` reads “On this page” unless you give it children. `level` on `TocItem` indents a subsection.

## A whole example

```tsx
import * as React from "react"

import { Toc, TocItem, TocLink, TocList, TocTitle } from "@prismshadow/penguin-kit"

const sections = [
  { id: "toc-demo-install", title: "Install", level: 2, text: "Run the installer, then sign in." },
  { id: "toc-demo-configure", title: "Configure", level: 2, text: "Settings live in your home folder and in each project." },
  { id: "toc-demo-models", title: "Models", level: 3, text: "Add a provider key, then pick a default model." },
  { id: "toc-demo-machines", title: "Machines", level: 3, text: "Connect a machine so sessions can run on it." },
  { id: "toc-demo-run", title: "Run your first session", level: 2, text: "Pick a project, describe the task, and approve the first command." },
] as const

export function TocDemo() {
  const scroller = React.useRef<HTMLDivElement>(null)
  const container = React.useCallback(() => scroller.current, [])
  return (
    <div className="flex w-full max-w-xl flex-col-reverse gap-4 sm:h-72 sm:flex-row sm:gap-6">
      <div
        ref={scroller}
        tabIndex={0}
        role="region"
        aria-label="Guide"
        className="h-56 overflow-y-auto sm:h-auto sm:flex-1 rounded-lg border p-4 text-sm outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        {sections.map((section) => (
          <section key={section.id} className="flex flex-col gap-2 pb-16">
            <h3 id={section.id} className="font-semibold">
              {section.title}
            </h3>
            <p className="text-muted-foreground">
              {section.text}
            </p>
          </section>
        ))}
      </div>
      <Toc container={container} offset={24} aria-label="Guide contents" className="shrink-0 sm:w-40">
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
```
