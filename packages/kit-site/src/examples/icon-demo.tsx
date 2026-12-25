import { PuzzleIcon } from "lucide-react"

import { Icon } from "@prismshadow/penguin-kit"

const sources = [
  {
    caption: "Built in",
    icon: (
      <span className="flex items-center gap-2">
        <Icon name="search" />
        <Icon name="settings" />
      </span>
    ),
  },
  { caption: "Lucide", icon: <Icon icon={PuzzleIcon} /> },
  { caption: "SVG in text color", icon: <Icon src={`${import.meta.env.BASE_URL}images/plugin-mark.svg`} variant="mask" /> },
  { caption: "Image", icon: <Icon src={`${import.meta.env.BASE_URL}avatars/02.png`} className="rounded-sm" /> },
]

export function IconDemo() {
  return (
    <div className="flex flex-wrap items-start justify-center gap-6 text-center">
      {sources.map(({ caption, icon }) => (
        <figure key={caption} className="flex flex-col items-center gap-2">
          {icon}
          <figcaption className="text-muted-foreground text-xs">{caption}</figcaption>
        </figure>
      ))}
    </div>
  )
}
