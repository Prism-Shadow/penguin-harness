import * as React from "react"
import { writeClipboard } from "@prismshadow/penguin-kit"

import { copyText } from "./copy-text"

/** Copies a text, or one that is loaded, and is `copied` for a moment once it is on the clipboard. Call it in the press itself. */
export function useCopy() {
  const [copied, setCopied] = React.useState(false)
  const timer = React.useRef(0)
  React.useEffect(() => () => clearTimeout(timer.current), [])
  const copy = async (text: string | Promise<string>) => {
    if (!(await (typeof text === "string" ? writeClipboard(text) : copyText(text, writeClipboard)))) return
    setCopied(true)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), 1500)
  }
  return { copied, copy }
}
