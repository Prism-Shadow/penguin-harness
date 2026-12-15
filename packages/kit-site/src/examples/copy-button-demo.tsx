"use client"

import * as React from "react"

import { CopyButton, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

const command = sessions.fixFlaky.waitingFor?.command ?? ""

/** True while the element's content is wider than the element. */
function useOverflowsX<T extends HTMLElement>() {
  const ref = React.useRef<T>(null)
  const [overflows, setOverflows] = React.useState(false)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setOverflows(el.scrollWidth > el.clientWidth + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, overflows] as const
}

export default function CopyButtonDemo() {
  const [scroller, overflows] = useOverflowsX<HTMLSpanElement>()
  return (
    <div className="flex max-w-full min-w-0 items-center gap-2 rounded-lg border py-1 pr-1 pl-3 font-mono text-sm">
      {/* A command is one line: it scrolls rather than breaking inside a token. It is a tab stop
          only while it overflows, so the keyboard can scroll it; its ring is drawn inside. */}
      <span
        ref={scroller}
        tabIndex={overflows ? 0 : undefined}
        className="scroll-fade-x scrollbar-none min-w-0 overflow-x-auto whitespace-nowrap rounded-sm outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"
      >
        {command}
      </span>
      <Tooltip>
        <TooltipTrigger render={<CopyButton value={command} />} />
        <TooltipContent>Copy command</TooltipContent>
      </Tooltip>
    </div>
  )
}
