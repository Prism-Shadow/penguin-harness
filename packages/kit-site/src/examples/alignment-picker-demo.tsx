import { useState } from "react"
import { AlignmentPicker, type Alignment } from "@prismshadow/penguin-kit"

const names: Record<Alignment, string> = {
  "left top": "Top left",
  "center top": "Top",
  "right top": "Top right",
  "left center": "Left",
  "center center": "Center",
  "right center": "Right",
  "left bottom": "Bottom left",
  "center bottom": "Bottom",
  "right bottom": "Bottom right",
}

export default function AlignmentPickerDemo() {
  const [at, setAt] = useState<Alignment>("center center")
  return (
    <div className="flex items-center gap-4 text-sm">
      <AlignmentPicker
        aria-label="Picture position"
        value={at}
        onValueChange={setAt}
        getLabel={(point) => names[point]}
      />
      <span className="w-24 text-muted-foreground">{names[at]}</span>
    </div>
  )
}
