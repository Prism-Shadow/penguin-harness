import { describe, expect, it } from "vitest";
import { kitUse, type HandKind, type LibraryParts } from "../src/kit-use.js";

const KIT: LibraryParts = {
  from: "@prismshadow/penguin-kit",
  components: new Set(["Badge", "Button", "Card", "Item"]),
  slots: new Set(["item-content"]),
  before: "@prismshadow/penguin-ui",
};
const IMPORT = 'import { Button, Card, Item as Row } from "@prismshadow/penguin-kit";\n';
const use = (body: string, path = "library/x/src/web/a.tsx") =>
  kitUse([{ path, text: IMPORT + body }], KIT);
const kinds = (body: string): HandKind[] => use(body).hands.map((h) => h.kind);
const wrap = (jsx: string) => `export const View = () => (\n  ${jsx}\n);\n`;

describe("what is made by hand", () => {
  it.each<[string, HandKind, string]>([
    ["a raw button", "raw-control", "<button>Save</button>"],
    ["a table of its own", "raw-control", "<table><tbody /></table>"],
    ["a control from a role", "role", '<div role="switch" />'],
    ["a picture drawn in place", "svg", '<svg viewBox="0 0 1 1"><path d="M0 0" /></svg>'],
    ["a box", "box", '<div className="rounded-lg border" />'],
    ["a one-off size", "size", '<div className="w-[13px]" />'],
    ["a one-off size in a style", "size", "<div style={{ width: 13 }} />"],
    ["a one-off colour", "color", '<div className="text-[#123456]" />'],
    ["a one-off shadow", "shadow", '<div className="shadow-[0_1px_2px_black]" />'],
    ["an own turning width", "width", '<div className="@max-[31rem]:hidden" />'],
    ["reaching into a part", "reach", '<Card className="[&_svg]:size-4" />'],
    ["a forced class", "forced", '<Card className="p-0!" />'],
    ["a frame put on a part", "frame", '<Card className="border bg-card" />'],
    ["a part of another size than its own", "resized", '<Button className="h-7 text-xs" />'],
    ["a type size by the text around it", "size", '<p className="text-[0.92em]" />'],
    ["a frame under the pointer", "frame", '<Card className="hover:shadow-lg" />'],
  ])("finds %s", (_, kind, jsx) => {
    expect(kinds(wrap(jsx))).toEqual([kind]);
  });

  it.each([
    ["parts of the library", '<Card className="mt-4"><Button>Save</Button></Card>'],
    ["a tag a part is told to be", '<Row render={<button type="button" />}>Open</Row>'],
    ["a size the theme or a variable gives", '<div className="w-64 h-[var(--row-height)]" />'],
    ["a state of the element itself", '<Card className="[&:hover]:underline" />'],
    ["an alert that only speaks", '<p role="alert" className="text-sm">Lost</p>'],
    ["a height or a gap by the text", '<span className="h-[1lh] px-[0.3em]" />'],
    ["the middle of a line", '<span className="mt-[calc((1lh-100%)/2)]" />'],
    ["a part's place and width", '<Button className="mt-2 w-full self-end" />'],
    ["the room a card fills", '<Card className="h-112" />'],
    ["a rounded box without a ground", '<div className="rounded-lg p-2" />'],
  ])("leaves alone %s", (_, jsx) => {
    expect(kinds(wrap(jsx))).toEqual([]);
  });

  it("reads a long number once, however it ends", () => {
    const started = performance.now();
    const height = `h-[calc(1lh-${"1".repeat(2000)}px)]`;
    expect(kinds(wrap(`<span className="${height}" />`))).toEqual(["size"]);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("finds a box whose classes stand in a constant or a table", () => {
    const text =
      'const BOX = "rounded-lg border bg-card p-2";\nconst LOOK = { box: "rounded-md border px-2" };\n';
    expect(kinds(text)).toEqual(["box", "box"]);
  });

  it.each([
    ["a frame with square corners", '<div className="border p-3" />'],
    ["a bar", '<div className="h-1 w-full bg-muted" />'],
    ["a line", '<span className="h-px flex-1 bg-border" />'],
    ["a row that lights up", '<li className="px-2 hover:bg-accent" />'],
    ["a row that lights up a little", '<li className="px-2 hover:bg-muted/50" />'],
    ["a line that is a border", '<div className="absolute inset-x-0 border-t" />'],
    ["a bar between two steps", '<i className="h-0.75 w-8 bg-primary" />'],
    [
      "a bar as long as its share",
      '<i className="h-2" style={{ width: `${x}%`, background: c }} />',
    ],
    [
      "a bar in a colour of its own",
      '<i className="h-2 rounded-full" style={{ background: c }} />',
    ],
  ])("finds a part without round corners: %s", (_, text) => {
    expect(kinds(wrap(text))).toEqual(["box"]);
  });

  it.each([
    ["the ground of a page", '<main className="h-full bg-background p-4" />'],
    ["a bar across a page", '<div className="border-b bg-background px-4 py-2" />'],
    ["a frame nobody sees", '<div className="border border-transparent p-2" />'],
    ["the ground of a page with a size", '<main className="h-[100dvh] w-[30rem] bg-background" />'],
    ["the ground of chosen words", '<p className="selection:bg-accent" />'],
    ["a line under a head with words", '<header className="border-b px-4">Hi</header>'],
    ["a line before a word", '<p className="before:h-px before:bg-border" />'],
  ])("counts no part in: %s", (_, text) => {
    expect(kinds(wrap(text))).not.toContain("box");
  });

  it("finds own CSS over a part, and leaves other CSS alone", () => {
    const css = '[data-slot="item-content"] { color: red }\n.mine { color: red }\n';
    const { hands } = kitUse([{ path: "library/x/src/web/a.css", text: css }], KIT);
    expect(hands.map((h) => [h.kind, h.beside])).toEqual([["css", "item-content"]]);
  });

  it("finds a rule on a class of our own that stands on a part of the library", () => {
    const tsx = `import { Button, Card } from "@prismshadow/penguin-kit";
import { ROW } from "./row";
export const A = () => (
  <div className="page">
    <Button className={cn(ROW, "wide")} />
    <Card className="sheet hover:bright" />
  </div>
);
`;
    const css =
      ".row { padding: 0 }\n.foot > .row > svg { color: red }\n.sheet { gap: 0 }\n.page { gap: 0 }\n.bright { gap: 0 }\n";
    const { hands } = kitUse(
      [
        { path: "library/x/src/web/a.css", text: css },
        { path: "library/x/src/web/row.ts", text: 'export const ROW = "row shrink-0";\n' },
        { path: "library/x/src/web/a.tsx", text: tsx },
      ],
      KIT,
    );
    expect(hands.map((h) => [h.kind, h.found, h.beside])).toEqual([
      ["css", ".row", "Button"],
      ["css", ".foot > .row > svg", "Button"],
      ["css", ".sheet", "Card"],
    ]);
  });

  it("finds the same composition in two places, the outer one only", () => {
    const row =
      '<li className="flex min-w-0 items-center gap-2 px-3 py-1"><p className="truncate" /></li>';
    const { hands } = kitUse(
      ["a", "b"].map((n) => ({ path: `library/${n}/src/web/${n}.tsx`, text: wrap(row) })),
      KIT,
    );
    expect(hands.map((h) => [h.kind, h.path, h.beside])).toEqual([
      ["repeat", "library/a/src/web/a.tsx", "library/b/src/web/b.tsx:2"],
      ["repeat", "library/b/src/web/b.tsx", "library/a/src/web/a.tsx:2"],
    ]);
  });

  it("calls a component a twin only while it leaves the library's part out", () => {
    const own =
      'function PlanBadge() {\n  return <span className="rounded-full bg-accent">Pro</span>;\n}\n';
    const made =
      'function SaveButton() {\n  return <Button className="mt-1"><b className="font-medium">Save</b></Button>;\n}\n';
    const line = 'function DueBadge() {\n  return <b className="text-xs">Due</b>;\n}\n';
    const twins = use(own + made + line).hands.filter((h) => h.kind === "twin");
    expect(twins.map((h) => [h.found, h.beside])).toEqual([["PlanBadge", "Badge"]]);
  });
});

describe("the library of before", () => {
  const found = (text: string, path = "library/x/src/web/a.tsx") =>
    kitUse([{ path, text }], KIT).hands.map((h) => [h.kind, h.beside]);
  it.each([
    ['import { Button, toastError } from "@prismshadow/penguin-ui";', "Button"],
    ['import type { Failure } from "@prismshadow/penguin-ui";', undefined],
    ['export { boot } from "@prismshadow/penguin-ui/boot";', undefined],
    ['const ui = await import("@prismshadow/penguin-ui/a2ui");', undefined],
  ])("counts each import: %s", (line, beside) => {
    expect(found(`${line}\n`)).toEqual([["before", beside]]);
  });
  it("counts its sheet and its classes in a plain page", () => {
    const page = '<link rel="stylesheet" href="/workbench-ui.css" />\n<p class="wb-muted">Hi</p>\n';
    expect(found(page, "a.html")).toHaveLength(2);
  });
  it("leaves a comment about it alone", () => {
    expect(found('// was: import { Button } from "@prismshadow/penguin-ui";\n')).toEqual([]);
  });
});

it("counts, inside the library, what is off its own scale, and not what makes a part", () => {
  const text =
    'import { Button } from "./button";\nexport const Box = () => (\n  <div className="rounded-lg border w-[13px]"><Button /><button /></div>\n);\n';
  const { files, hands } = kitUse([{ path: "packages/kit/src/box.tsx", text }], {
    ...KIT,
    inside: true,
  });
  expect(files[0]!.parts).toBe(1);
  expect(hands.map((h) => h.kind)).toEqual(["size"]);
});

describe("a place that stays", () => {
  const box = (comment: string) =>
    `export const View = () => (\n  // ${comment}\n  <div className="rounded-lg border" />\n);\n`;
  it("carries the reason of the line above it", () => {
    expect(use(box("ui-allow hand-box: the frame of a photograph")).hands).toMatchObject([
      { kind: "box", reason: "the frame of a photograph" },
    ]);
  });
  it.each(["ui-allow hand-box: ok", "ui-allow hand-size: the frame of a photograph"])(
    "needs a reason, for its own kind: %s",
    (comment) => {
      expect(use(box(comment)).hands[0]!.reason).toBeUndefined();
    },
  );
});

it("names an excuse that excuses nothing", () => {
  const text = `export const View = () => (\n  // ui-allow hand-box, hand-size: the frame of a photograph\n  <div className="rounded-lg border" />\n);\n`;
  expect(use(text).unused).toEqual([
    { path: "library/x/src/web/a.tsx", line: 3, kind: "hand-size" },
  ]);
});

it("counts parts, what is drawn by hand and what only places things", () => {
  const { files } = use(
    wrap('<div className="flex"><Card /><Row /><p className="text-sm">Hi</p></div>'),
  );
  expect(files).toEqual([{ path: "library/x/src/web/a.tsx", parts: 2, byHand: 1, plain: 1 }]);
});

it("takes an address, a file left out and a sentence for what they are", () => {
  const text = [
    'const pages = ["*://*/api/*", "!/package.json", "!/readme{,.*[^~$]}"];',
    'const told = `icon: { "data": "<svg ..." }`;',
  ].join("\n");
  expect(kitUse([{ path: "library/x/src/a.ts", text }], KIT).hands).toEqual([]);
});

it("calls no component a twin that is made of any part of the library", () => {
  const text =
    'import { Button } from "@prismshadow/penguin-kit";\nfunction PlanCard() {\n  return <div className="rounded-lg border bg-card"><Button>Go</Button></div>;\n}\n';
  const kinds = kitUse([{ path: "library/x/src/web/a.tsx", text }], KIT).hands.map((h) => h.kind);
  expect(kinds).toContain("box");
  expect(kinds).not.toContain("twin");
});
