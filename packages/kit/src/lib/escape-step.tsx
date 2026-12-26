"use client"

import * as React from "react"
import { StepsContext } from "./page-overlays"
import { dropHeldKey, useFieldReturnFocus } from "./return-focus"

// Stands beside an editor that is open inside a dialog, a sheet or a drawer, and goes with it: Escape
// runs `onEscape`, from wherever the focus is in the dialog, and leaves the dialog open. An open list or
// menu still goes first. Once the editor has gone the focus is on the button that opened it.
export function EscapeStep({ onEscape }: { onEscape: () => void }): null {
  useFieldReturnFocus()
  const steps = React.useContext(StepsContext)
  const latest = React.useRef(onEscape)
  latest.current = onEscape
  React.useLayoutEffect(() => {
    const all = steps?.current
    if (!all) return
    const step = () => {
      // Held down, the key would go on to the dialog.
      dropHeldKey()
      latest.current()
    }
    all.push(step)
    return () => void all.splice(all.indexOf(step), 1)
  }, [steps])
  return null
}
