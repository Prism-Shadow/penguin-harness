/** One file that opens from disk: the viewer, and the data it draws. */
import type { PageData } from "./page";

export interface Viewer {
  script: string;
  style: string;
}

/** The page asks for nothing from anywhere, and the browser holds it to that. */
const POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data:",
  "font-src data:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const escaped = (text: string) => text.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`);

export function htmlOf(page: PageData, { script, style }: Viewer): string {
  const [language] = page.languages;
  const { title, lead } = page.words[language!];
  return `<!doctype html>
<html lang="${language === "zh" ? "zh-CN" : "en"}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${escaped(lead)}">
<title>${escaped(title)}</title>
<script>
try {
  var theme = localStorage.getItem("penguin-site.theme");
} catch {}
if (theme === "dark" || (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches))
  document.documentElement.classList.add("dark");
</script>
<style>${style.replace(/<\/style/gi, "<\\/style")}</style>
</head>
<body>
<div id="root"></div>
<script type="application/json" id="map-data">${JSON.stringify(page).replaceAll("<", "\\u003c")}</script>
<script type="module">${script.replace(/<\/script/gi, "<\\/script").replaceAll("<!--", "<\\!--")}</script>
</body>
</html>
`;
}
