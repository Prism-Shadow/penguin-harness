import {
  HtmlPreview,
  HtmlPreviewContent,
  HtmlPreviewHeader,
  HtmlPreviewTitle,
  HtmlPreviewToggle,
} from "@prismshadow/penguin-kit"

import { usd, weeklyBudget, weeklyBudgetPercent } from "../blocks/demo-data"

const html = `<!doctype html>
<html>
  <body style="font: 15px/1.5 system-ui, sans-serif">
    <h2>Weekly spend</h2>
    <p>${usd(weeklyBudget.spent)} of the ${usd(weeklyBudget.limit)} budget, <span id="pct"></span> used.</p>
    <progress max="100" value="${weeklyBudgetPercent}"></progress>
    <script>document.getElementById("pct").textContent = "${weeklyBudgetPercent}%"</script>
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
