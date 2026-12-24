// @vitest-environment jsdom
/**
 * Text in the PowerPoint file Slides exports, read back from the .pptx the shipped library writes.
 *
 * - Given lines made with Enter, a line break, headings or a list, each is a paragraph of its own.
 * - Given a bulleted or numbered list, each item carries one bullet or number, also when it has
 *   several lines.
 * - Given bold words inside a line, or line breaks in the markup between two blocks, no paragraph
 *   is added.
 * - Given a table cell with several lines, they stay apart too.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, expect, it } from "vitest";
import { exportPowerPoint } from "../workbenches/slides/ui/powerpoint.js";

interface Zip {
  file(name: string): { async(type: "string"): Promise<string> };
}

beforeAll(() => {
  // The page loads the library with a script element, which jsdom does not fetch.
  const vendor = path.join(import.meta.dirname, "../workbenches/slides/ui/vendor");
  const bundle = readFileSync(path.join(vendor, "pptxgen-4.0.1.bundle.js"), "utf8");
  const append = document.head.append.bind(document.head);
  document.head.append = (...nodes) => {
    const [script] = nodes;
    if (!(script instanceof HTMLScriptElement)) return append(...nodes);
    // Without `process` it takes itself to be in a page, as it is there.
    const load = new Function("process", `${bundle}\nreturn { PptxGenJS, JSZip: window.JSZip };`);
    Object.assign(window, load());
    script.onload?.(new Event("load"));
  };
});

/**
 * The paragraphs of the first slide holding `element`: each one's text, with `|` between its runs
 * and `/` for a line break inside it, and how it is marked.
 */
async function paragraphs(element: object): Promise<{ text: string; mark: string }[]> {
  const blob: Blob = await exportPowerPoint({
    title: "Deck",
    slides: [{ id: "a", elements: [{ x: 0, y: 0, w: 400, h: 200, ...element }] }],
  });
  const { JSZip } = window as unknown as { JSZip: { loadAsync(data: unknown): Promise<Zip> } };
  const zip = await JSZip.loadAsync(blob);
  const xml = await zip.file("ppt/slides/slide1.xml").async("string");
  return [...xml.matchAll(/<a:p>(.*?)<\/a:p>/gs)].map(([, body = ""]) => ({
    text: body
      .split("<a:br/>")
      .map((line) => [...line.matchAll(/<a:t>(.*?)<\/a:t>/gs)].map((run) => run[1]).join("|"))
      .join("/"),
    mark: /<a:bu(Char|AutoNum)/.exec(body)?.[1] ?? "",
  }));
}

const text = (html: string, align?: string) => paragraphs({ type: "text", html, align });
const plain = (...lines: string[]) => lines.map((line) => ({ text: line, mark: "" }));

it.each([
  ["Enter in a text box", "One<div>Two</div><div>Three</div>", plain("One", "Two", "Three")],
  ["paragraphs", "<p>One</p>\n<p>Two</p>\n", plain("One", "Two")],
  ["a line break", "One<br>Two", plain("One", "Two")],
  ["an empty line", "<div>One</div><div><br></div><div>Two</div>", plain("One", "", "Two")],
  ["headings", "<h1>Title</h1><h2>Part</h2>Body", plain("Title", "Part", "Body")],
  ["a line with only a space", "One<div>&nbsp;</div>Two", plain("One", "\u{a0}", "Two")],
  [
    "line breaks in the markup",
    "<p>One</p>\nTwo\nmore <b>x</b>\n<p>3</p>",
    plain("One", "Two more |x| ", "3"),
  ],
  ["bold words in a line", "One <b>bold</b> <i>line</i>", plain("One |bold| |line")],
])("%s", async (_, html, expected) => {
  expect(await text(html)).toEqual(expected);
});

it.each([undefined, "center"])("keeps a list's lines apart, marked, aligned %s", async (align) => {
  const bullets = "Plan<ul>\n<li>One</li>\n<li>Two <b>bold</b></li>\n</ul>";
  expect(await text(bullets, align)).toEqual([
    { text: "Plan", mark: "" },
    { text: "One", mark: "Char" },
    { text: "Two |bold", mark: "Char" },
  ]);
  expect(await text("<ol><li>One</li><li>Two</li></ol>", align)).toEqual([
    { text: "One", mark: "AutoNum" },
    { text: "Two", mark: "AutoNum" },
  ]);
});

it("gives a list item of several lines one bullet or number", async () => {
  expect(await text("<ol><li>One<br>Two <b>bold</b></li><li><p>3</p><p>4</p></li></ol>")).toEqual([
    { text: "One/Two |bold", mark: "AutoNum" },
    { text: "3/4", mark: "AutoNum" },
  ]);
  const nested = "<ul><li>One<ul><li>Sub</li></ul>after</li><li>Two</li></ul>";
  expect(await text(nested)).toEqual([
    { text: "One", mark: "Char" },
    { text: "Sub", mark: "Char" },
    { text: "after", mark: "" },
    { text: "Two", mark: "Char" },
  ]);
});

it("keeps the lines of a table cell apart", async () => {
  const rows = [{ cells: [{ html: "<div>One</div><div>Two</div>" }, { html: "Three" }] }];
  expect(await paragraphs({ type: "table", rows })).toEqual(plain("One", "Two", "Three"));
});
