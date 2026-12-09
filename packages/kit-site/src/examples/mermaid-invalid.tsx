import { Mermaid } from "@prismshadow/penguin-kit"

const source = `flowchart LR
  A[Start] --> B{Decide
  B --> C`

export function MermaidInvalid() {
  return <Mermaid className="w-full max-w-xl">{source}</Mermaid>
}
