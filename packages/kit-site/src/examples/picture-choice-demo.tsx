import { useState } from "react"
import {
  PictureChoice,
  PictureChoiceAdd,
  PictureChoiceLabel,
  PictureChoiceMedia,
  PictureChoiceNote,
  PictureChoices,
} from "@prismshadow/penguin-kit"

const faces = [
  { value: "sans", name: "Sans", note: "Geist", className: "font-sans" },
  { value: "mono", name: "Mono", note: "Geist Mono", className: "font-mono" },
  { value: "serif", name: "Serif", note: "Georgia", className: "font-serif" },
]

export default function PictureChoiceDemo() {
  const [face, setFace] = useState("sans")
  return (
    <div className="grid w-full max-w-md grid-cols-4 gap-3">
      <PictureChoices
        aria-label="Typeface"
        value={face}
        onValueChange={setFace}
        className="contents"
      >
        {faces.map((option) => (
          <PictureChoice key={option.value} value={option.value}>
            <PictureChoiceMedia className="flex h-14 items-center justify-center bg-background text-xl">
              <span className={option.className}>Aa</span>
            </PictureChoiceMedia>
            <PictureChoiceLabel>
              {option.name}
              <PictureChoiceNote>{option.note}</PictureChoiceNote>
            </PictureChoiceLabel>
          </PictureChoice>
        ))}
      </PictureChoices>
      <PictureChoiceAdd>
        <PictureChoiceMedia className="h-14" />
        Add a font
      </PictureChoiceAdd>
    </div>
  )
}
