import { Mermaid } from "@prismshadow/penguin-kit"

const source = `stateDiagram-v2
  [*] --> Queued
  Queued --> Running
  Running --> Waiting: needs approval
  Waiting --> Running: allowed
  Running --> Done
  Running --> Failed
  Done --> [*]`

export function MermaidStates() {
  return <Mermaid className="w-full max-w-xl">{source}</Mermaid>
}
