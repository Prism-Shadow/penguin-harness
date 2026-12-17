import { Mermaid } from "@prismshadow/penguin-kit"

const source = `sequenceDiagram
  participant U as You
  participant A as Agent
  participant H as Host
  U->>A: Deploy the preview
  A->>H: run_command(deploy)
  H-->>U: Approval needed
  U->>H: Allow once
  H-->>A: Exit code 0
  A-->>U: Deployed`

export function MermaidSequence() {
  return <Mermaid className="w-full max-w-xl">{source}</Mermaid>
}
