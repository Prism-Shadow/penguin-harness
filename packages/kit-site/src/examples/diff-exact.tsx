import * as React from "react"

import { Button, Diff, DiffContent, DiffFooter, Kbd } from "@prismshadow/penguin-kit"

const lines = Array.from({ length: 12 }, (_, i) => `retry_${i + 1} = ${(i + 1) * 2}`)
const before = lines.join("\n")
const after = [...lines.slice(0, 2), "retry_3 = 8\r", ...lines.slice(3), ""].join("\n")

export function DiffExact() {
  const [open, setOpen] = React.useState(false)
  return (
    <Diff before={before} after={after} exact context={Infinity} className="w-full max-w-md">
      <DiffContent
        wrap
        rows={open ? undefined : 6}
        renderText={(line, from, to) =>
          line
            .slice(from, to)
            .split(/(\r)/)
            .map((text, i) => (text === "\r" ? <Kbd key={i}>CR</Kbd> : text))
        }
      />
      <DiffFooter>
        <span>{open ? "" : "9 more lines below"}</span>
        <Button size="xs" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show all"}
        </Button>
      </DiffFooter>
    </Diff>
  )
}
