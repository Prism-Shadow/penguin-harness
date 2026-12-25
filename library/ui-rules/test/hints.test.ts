/** What an Agent hears of a page it wrote with the kit, and when it hears nothing. */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { guideOf, pageHints } from "../src/hints.js";
import type { LibraryParts } from "../src/kit-use.js";
import { COMPONENTS, WIDGETS } from "../src/rules/controls.js";

const kit = "@prismshadow/penguin-kit";
const before = "@prismshadow/penguin-ui";
const library: LibraryParts = {
  from: kit,
  before,
  components: new Set(["Button", "Card", "Input", "Item", "Progress", "Tabs", "ToggleGroup"]),
  slots: new Set(),
};
const page = (body: string, from = kit, path = "ui/app.tsx") => ({
  path,
  text: `import { Card } from "${from}";\nexport const App = () => (\n${body}\n);\n`,
});
const told = (body: string, from?: string) => pageHints([page(body, from)], library);

describe("the hints about a page", () => {
  it("name the place, the part to write and its page in the guide", () => {
    expect(told("<Card><input value={name} /></Card>")).toEqual([
      "1. ui/app.tsx:3: <input> made by hand. Write what @prismshadow/penguin-kit has: `Input` (kit/input.md). [hand-raw-control]",
      "Right as it is? Say why on the line above: {/* ui-allow hand-<kind>: <reason> */}",
    ]);
  });

  it("say the same thing once, with a count", () => {
    const inputs = Array.from({ length: 5 }, () => "<input />").join("\n");
    expect(told(`<Card>\n${inputs}\n</Card>`)[0]).toMatch(
      /^1\. ui\/app\.tsx:4,5,6 and 2 more: <input> made by hand\./,
    );
  });

  it.each([
    ["a filter that is chosen", "<button aria-pressed={on}>Tea</button>", "ToggleGroup"],
    ["a page's tab", '<button aria-current="page">Today</button>', "Tabs"],
    ["a whole row", "<button><span>Tea</span><span>12</span></button>", "Item"],
    [
      "one step of a rating",
      "<button key={n}><span>{n}</span><span>Good</span></button>",
      "ToggleGroup",
    ],
    ["a button", "<button><Trash /></button>", "Button"],
    [
      "a button with an icon and its word",
      "<button><Trash /><span>Remove</span></button>",
      "Button",
    ],
  ])("know %s", (_, body, part) => {
    expect(told(`<Card>${body}</Card>`)[0]).toMatch(new RegExp(`has: \`${part}\`[ ,]`));
  });

  it("name a control with a look of its own once, and a box beside it", () => {
    const look = 'className="rounded-md border px-3"';
    const hints = told(`<Card>\n<button ${look}>Save</button>\n<div ${look}>Tea</div>\n</Card>`);
    expect(hints).toHaveLength(3);
    expect(hints[0]).toMatch(/^1\. ui\/app\.tsx:4: <button> made by hand\./);
    expect(hints[1]).toMatch(/^2\. ui\/app\.tsx:5: <div> .*\[hand-box\]$/);
  });

  it("name the part of a role once, in marks", () => {
    const line = (role: string, part: string, page: string) =>
      `1. ui/app.tsx:3: role="${role}" made by hand. Write what @prismshadow/penguin-kit has: ${part} (kit/${page}.md). [hand-role]`;
    const first = (role: string) => told(`<Card><div role="${role}" /></Card>`)[0];
    expect(first("dialog")).toBe(line("dialog", "`Dialog`", "dialog"));
    expect(first("progressbar")).toBe(line("progressbar", "`Progress`", "progress"));
  });

  it("are ten at most, controls first", () => {
    const roles = ["option", "combobox", "menu", "dialog", "tab", "switch", "checkbox", "radio"];
    const many = roles.map((role) => `<div role="${role}" />`).join("\n");
    const hints = told(
      `<Card>\n<div className="rounded-lg border" />\n${many}\n<button />\n<input />\n<select />\n</Card>`,
    );
    expect(hints).toHaveLength(11);
    expect(hints.join("\n")).not.toContain("hand-box");
    expect(hints.at(-1)).toMatch(/^2 more kinds are left out\. /);
  });

  it.each([
    ["a page of the library before", told("<button>Save</button>", before)],
    ["a page made of the kit's parts", told("<Card />")],
    [
      "a place whose reason is given",
      told("<Card>\n{/* ui-allow hand-raw-control: a bar of the chart */}\n<button />\n</Card>"),
    ],
    [
      "a bar of a chart that can be pressed",
      told(
        "<Card><button aria-pressed={on}><i style={{ height: `${share * 100}%` }} /><b>May</b></button></Card>",
      ),
    ],
    [
      "what names no part",
      told('<Card><svg viewBox="0 0 24 24" /><div className="w-[13px]" /></Card>'),
    ],
  ])("say nothing of %s", (_, hints) => {
    expect(hints).toEqual([]);
  });

  it("leave a file of the library before alone beside a page of the kit", () => {
    const old = page("<button>Save</button>", before, "ui/old.tsx");
    expect(pageHints([page("<Card />"), old], library)).toEqual([]);
  });

  it("send to a page the kit has", () => {
    const pages = resolve(import.meta.dirname, "../../../packages/kit-site/src/content/components");
    const parts = [COMPONENTS, WIDGETS].flatMap((table) => Object.values(table.product));
    for (const part of new Set([
      ...parts,
      ..."Item Tabs ToggleGroup Progress Slider Separator Tree RadioGroup ButtonGroup Alert HtmlPreview Video Image CodeBlock FileUploadOverlay Empty ItemGroup ScrollArea StatusDot Badge ItemMedia Card".split(
        " ",
      ),
    ]))
      expect(existsSync(resolve(pages, guideOf(part).replace("kit/", "") + "x")), part).toBe(true);
  });
});
