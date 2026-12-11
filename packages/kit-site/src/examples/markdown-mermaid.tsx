import { Markdown } from "@prismshadow/penguin-kit"

const source = `The approval flow:

\`\`\`mermaid
flowchart LR
  A[Tool call] --> B{Policy}
  B -->|allow| C[Run]
  B -->|ask| D[Wait for approval]
  D -->|Allow once| C
  D -->|Deny| E[Skip]
\`\`\`
`

export function MarkdownMermaid() {
  return <Markdown className="w-full max-w-xl">{source}</Markdown>
}
