import { HtmlPreview, HtmlPreviewContent, HtmlPreviewHeader, HtmlPreviewToggle } from "@prismshadow/penguin-kit"

const html = `<main style="font: 15px system-ui; padding: 16px">
  <h2 style="margin: 0">Hello</h2>
  <p>This page opens on its source.</p>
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
