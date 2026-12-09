import {
  HtmlPreview,
  HtmlPreviewContent,
  HtmlPreviewHeader,
  HtmlPreviewTitle,
  HtmlPreviewToggle,
} from "@prismshadow/penguin-kit"

const html = `<!doctype html>
<html>
  <head>
    <style>
      body { font: 15px/1.5 system-ui, sans-serif; margin: 24px; color: #1d2433; }
      h1 { font-size: 20px; margin: 0 0 8px; }
      .bar { height: 10px; border-radius: 5px; background: #e6ebf2; overflow: hidden; }
      .bar > div { height: 100%; width: 64%; background: #2f6fde; }
    </style>
  </head>
  <body>
    <h1>Weekly spend</h1>
    <p>$12.80 of the $20.00 budget, <span id="pct"></span> used.</p>
    <div class="bar"><div></div></div>
    <script>document.getElementById("pct").textContent = "64%"</script>
  </body>
</html>`

export function HtmlPreviewDemo() {
  return (
    <HtmlPreview className="w-full max-w-xl">
      <HtmlPreviewHeader>
        <HtmlPreviewTitle>report.html</HtmlPreviewTitle>
        <HtmlPreviewToggle className="ms-auto" />
      </HtmlPreviewHeader>
      <HtmlPreviewContent title="Weekly spend report">{html}</HtmlPreviewContent>
    </HtmlPreview>
  )
}
