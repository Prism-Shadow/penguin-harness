import { Mermaid } from "@prismshadow/penguin-kit"

const source = `stateDiagram-v2
  direction LR
  [*] --> Queued
  Queued --> Running
  Running --> Waiting: Needs you to approve
  Waiting --> Running: Allowed
  Running --> Done
  Running --> Failed
  Done --> [*]`

export function MermaidStates() {
  return <Mermaid className="w-full max-w-xl">{source}</Mermaid>
}
