import { Mermaid } from "@prismshadow/penguin-kit"

const source = `flowchart LR
  A[Tool call] --> B{Policy}
  B -->|allow| C[Run]
  B -->|ask| D[Wait for approval]
  D -->|Allow once| C
  D -->|Deny| E[Skip]`

export function MermaidDemo() {
  return <Mermaid className="w-full max-w-xl">{source}</Mermaid>
}
