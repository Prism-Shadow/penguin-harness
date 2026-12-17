import { PuzzleIcon } from "lucide-react"

import { Icon } from "@prismshadow/penguin-kit"

const plugins = [
  { name: "Charts", src: `${import.meta.env.BASE_URL}images/plugin-mark.svg` },
  { name: "Web search", src: `${import.meta.env.BASE_URL}images/missing.svg` },
  { name: "Notes", src: undefined },
]

export function IconImage() {
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {plugins.map((plugin) => (
        <li key={plugin.name} className="flex items-center gap-2">
          <Icon src={plugin.src} variant="mask" className="text-muted-foreground">
            <PuzzleIcon />
          </Icon>
          {plugin.name}
        </li>
      ))}
    </ul>
  )
}
