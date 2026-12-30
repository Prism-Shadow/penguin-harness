// @vitest-environment jsdom
/**
 * The file preview shows the file's own text, letter by letter. The colours the tokenizer writes are
 * replaced by the kit's on their way to the page, and a file may hold the same words as those
 * colours: a `style="color:#d73a49"` in its code was shown as `style="color:var(--code-keyword)…"`.
 *
 * The app's own tokenizer, which jsdom runs on the main thread, and the preview as the app draws it.
 */
import { afterEach, expect, it } from "vitest";
import { createElement as h } from "react";
import { CodeHighlighterProvider } from "../src/lib/highlight/use-code-layout";
import { FileSource } from "@prismshadow/penguin-library-workspace/web/files/source";
import { highlightCode } from "../src/lib/highlight/code-highlight";
import { mount, unmountAll, waitFor } from "./helpers/dom";

const STYLED = [
  `<p style="color:#ff0000;background-color:#ffffff">Hi</p>`,
  `<b style="color:#d73a49">`,
  `<span style="color:#24292e;--shiki-dark:#e1e4e8">a</span>`,
  `<pre class="shiki" style="color:var(--code-foreground)" tabindex="0"><code>`,
  `</code></pre> &lt; &#x3C; &quot; &amp; > < " $1 $& style="color:#032f62"`,
];
const FILES: Record<string, string[]> = {
  js: [
    "// " + STYLED[1],
    ...STYLED.map((text) => `const a = '${text}';`),
    "const t = `" + STYLED[0] + "`;",
    'const c = { color: "#d73a49", style: "color:#005cc5;font-weight:bold" };',
    '"color:#d73a49"; a<b; a < pre; x = a <span >b;',
  ],
  python: [
    "# " + STYLED[2],
    ...STYLED.map((text) => `a = '${text}'`),
    `"""${STYLED[1]}"""`,
    "if a <pre and b> 1: pass",
  ],
  markdown: [
    "# " + STYLED[1],
    ...STYLED.map((text) => "In code `" + text + "` and in **" + text + "**"),
    "```html",
    ...STYLED,
    "```",
  ],
  html: STYLED,
  css: ['a[style="color:#d73a49"] { color: #d73a49; background-color: #ffffff; }'],
};

afterEach(async () => {
  await unmountAll();
});

it.each(Object.keys(FILES))(
  "a %s file's text is shown as it stands in the file",
  async (language) => {
    const lines = FILES[language]!;
    const code = lines.join("\n");
    // The engine and the grammar load on the first call; this waits for them, not for time.
    await highlightCode(code, language, { blockLines: true });
    await mount(
      h(CodeHighlighterProvider, {
        highlight: highlightCode,
        children: h(FileSource, { language, code, wrap: true }),
      }),
    );
    const shown = () => [...document.querySelectorAll("[data-slot=source-code] .line")];
    await waitFor(() => shown().some((line) => line.querySelector("span[style]") !== null), 50);
    expect(shown().map((line) => line.textContent)).toEqual(lines);
    // It is in the kit's inks, so the replacement did run.
    expect(document.querySelector('[data-slot=source-code] .line [style*="var(--code-"]')).not.toBe(
      null,
    );
  },
);
