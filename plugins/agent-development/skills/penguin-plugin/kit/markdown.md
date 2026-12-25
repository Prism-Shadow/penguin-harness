# Markdown

Renders Markdown with code, diagrams, math and citations, while it streams.

Import from `@prismshadow/penguin-kit`: `Markdown`, `MarkdownProvider`, `markdownAhead`.

## Props

- **Markdown** `size?: "default" | "sm"`, `pipeline?: MarkdownPipeline`, `renderFence?: MarkdownFence`, `components?: Components`, `remarkPlugins?: PluggableList`, `rehypePlugins?: PluggableList`, `blockRehypePlugins?: (start: number, end: number) => PluggableList | undefined`, `leftOut?: (blocks: readonly (readonly [number, number])[]) => readonly MarkdownLeftOut[]`, `blockRoots?: RefObject<number[]>`, `citations?: CitationItem[]`, `blockTrailer?: MarkdownBlockTrailer`, `after?`, `streaming?: boolean`
- **MarkdownProvider** `pipeline?: MarkdownPipeline`, `renderFence?: MarkdownFence`, `components?: Components`, `remarkPlugins?: PluggableList`, `rehypePlugins?: PluggableList`, `blockRehypePlugins?: (start: number, end: number) => PluggableList | undefined`, `leftOut?: (blocks: readonly (readonly [number, number])[]) => readonly MarkdownLeftOut[]`, `blockRoots?: RefObject<number[]>`, `citations?: CitationItem[]`, `blockTrailer?: MarkdownBlockTrailer`

## Usage

```tsx
import { Markdown } from "@prismshadow/penguin-kit"
```

```tsx fragment
<Markdown>{reply.text}</Markdown>
```

Raw HTML in the source shows as text, so a reply can't inject markup. Links to other sites open in a new tab. Bold and italic work next to Chinese punctuation, as in `**粗体（注）**后面`.

## A whole example

```tsx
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
```
