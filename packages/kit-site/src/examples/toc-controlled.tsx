"use client"

import * as React from "react"

import { Toc, TocItem, TocLink, TocList } from "@prismshadow/penguin-kit"

const steps = [
  ["overview", "Overview"],
  ["requirements", "Requirements"],
  ["troubleshooting", "Troubleshooting"],
] as const

export function TocControlled() {
  const [value, setValue] = React.useState<string>("requirements")
  return (
    <Toc value={value} aria-label="Guide" className="w-48">
      <TocList>
        {steps.map(([id, title]) => (
          <TocItem key={id}>
            <TocLink
              href={`#${id}`}
              onClick={(event) => {
                event.preventDefault()
                setValue(id)
              }}
            >
              {title}
            </TocLink>
          </TocItem>
        ))}
      </TocList>
    </Toc>
  )
}
