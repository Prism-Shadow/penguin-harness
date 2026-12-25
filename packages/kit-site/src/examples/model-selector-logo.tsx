import { ModelSelectorLogo } from "@prismshadow/penguin-kit"

const mark = { path: "M12 2 2 22h20Z" }

export function ModelSelectorLogoDemo() {
  return (
    <div className="flex items-center gap-6 text-sm">
      <span className="flex items-center gap-2">
        <ModelSelectorLogo provider="Vertex" mark={mark} />
        In a trigger
      </span>
      <span className="flex items-center gap-2">
        <ModelSelectorLogo provider="Vertex" variant="tile" mark={mark} />
        In a list
      </span>
      <span className="flex items-center gap-1">
        <ModelSelectorLogo provider="Vertex" variant="ink" mark={mark} />
        In a sentence
      </span>
    </div>
  )
}
