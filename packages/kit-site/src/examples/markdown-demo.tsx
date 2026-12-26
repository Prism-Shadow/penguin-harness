import { Markdown } from "@prismshadow/penguin-kit"

const source = `## Release checklist

The agent finished the **migration** and left three things for you to check:

1. Run \`pnpm test\` in \`packages/core\`.
2. Review the [changelog entry](https://example.com/changelog).
3. Approve the deploy.

\`\`\`ts
export default {
  approvals: { deploy: "ask", read_file: "allow" },
}
\`\`\`

| Step | Owner | Status |
| --- | --- | --- |
| Tests | Agent | Passed |
| Deploy | You | Waiting |

> Sessions that are already running keep their old policy until you restart them.

- [x] Migrate the schema
- [ ] Update the docs
`

export function MarkdownDemo() {
  return <Markdown className="w-full max-w-xl">{source}</Markdown>
}
