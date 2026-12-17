import { CodeBlock, CodeBlockContent } from "@prismshadow/penguin-kit"

const output = `$ pnpm build
> vite build

vite v7.3.7 building for production...
✓ 2114 modules transformed.
dist/index.html                  0.62 kB │ gzip:   0.38 kB
dist/assets/index-B3f9a2.css    84.10 kB │ gzip:  14.02 kB
dist/assets/index-D81c4e.js    612.44 kB │ gzip: 182.75 kB
✓ built in 4.21s`

export function CodeBlockBasic() {
  return (
    <div className="w-full max-w-md">
      <CodeBlock>
        <CodeBlockContent>{output}</CodeBlockContent>
      </CodeBlock>
    </div>
  )
}
