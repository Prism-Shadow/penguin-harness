import { HtmlPreview, HtmlPreviewContent, HtmlPreviewHeader, HtmlPreviewToggle } from "@prismshadow/penguin-kit"

import { testRun } from "../blocks/demo-data"

// The page the last full `pnpm test` wrote.
const html = `<main style="font: 15px system-ui">
  <h2>Tests passed</h2>
  <p>${testRun.passed} tests in ${testRun.seconds} seconds.</p>
</main>`

export function HtmlPreviewSource() {
  return (
    <HtmlPreview defaultValue="source" className="w-full max-w-md">
      <HtmlPreviewHeader>
        <HtmlPreviewToggle />
      </HtmlPreviewHeader>
      <HtmlPreviewContent>{html}</HtmlPreviewContent>
    </HtmlPreview>
  )
}
