import { ItalicIcon } from "lucide-react"

import { Toggle } from "@prismshadow/penguin-kit"

export function ToggleText() {
  return (
    <Toggle aria-label="Toggle italic">
      <ItalicIcon />
      Italic
    </Toggle>
  )
}
