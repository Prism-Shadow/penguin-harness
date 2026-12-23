/** A colour answer done as it says leaves text that can be read in every theme. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scan, type ScanFile, type Surface } from "../src/index.js";
import { BASE_BUTTON } from "../src/rules/states.js";
import { background, textOn, type Fill, type Tone } from "../src/rules/theme.js";
import {
  classColor,
  declarations,
  followed,
  followedClasses,
  least,
  pairs,
  read,
} from "./readable.js";

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const css = (text: string): ScanFile => ({ path: "ui/style.css", text });
const answers = (file: ScanFile, surface: Surface, rule: string) =>
  scan([file], { surface, rules: [rule] }).findings.map((f) => f.write ?? f.todo);
const colors = (text: string, surface: Surface) =>
  scan([css(text)], { surface, rules: ["color-pair", "fixed-color"] }).findings;

describe("the pairs an answer can name", () => {
  const TONES: readonly Tone[] = ["danger", "attention", "success", "info", "done", "neutral"];
  const FILLS: readonly Fill[] = [
    ...(["page", "surface", "hover", "pressed", "accent", "accent-hover", "inverse"] as const),
    ...TONES.flatMap((t) => [`soft-${t}`, `solid-${t}`, `solid-hover-${t}`] as const),
  ];
  const ink = (hue: number, light = 0.5, chroma = 0.2) => ({ hue, light, chroma, alpha: 1 });
  const INKS = [null, ink(0, 0, 0), ink(0, 0.6, 0), ink(0, 1, 0)].concat(
    [25, 70, 150, 250, 310].map((h) => ink(h)),
  );

  it.each(["app-plain", "app-tsx", "product"] as const)(
    "can all be read: %s",
    (surface) => {
      const poor = FILLS.flatMap((fill) =>
        INKS.flatMap((from) => {
          const text = textOn(fill, from, surface);
          const { ratio, look } = least(text, background(fill, surface), surface);
          return ratio >= 4.5 ? [] : [`${text} on ${fill}: ${ratio.toFixed(2)} ${look}`];
        }),
      );
      expect([...new Set(poor)]).toEqual([]);
      // Some 500 pairs under every look: seconds, on a machine with other work.
    },
    60_000,
  );
});

it("an answer can be typed as it stands: a value, or whole declarations", () => {
  const written = [
    ".slip { color: light-dark(#543e2d, #efdfca); background: light-dark(#fbf2df, #372e24) }",
    ".slip { border-color: light-dark(#dbbea0, #776047) }",
    ":root { --slip: light-dark(#fbf2df, #372e24) } .slip { background: var(--slip) }",
  ].flatMap((text) => answers(css(text), "app-plain", "fixed-color"));
  expect(written).toHaveLength(4);
  for (const answer of written)
    for (const part of answer!.split("; "))
      expect(part).toMatch(/^(-{0,2}[a-z][\w-]*: )?(var|color-mix)\([^:;]*\)$/);
});

/** A background with its text, the way pages write them. */
const PAIRS = [
  ".btn { background: #4f46e5; color: #fff }",
  ".error { background: #fecaca; color: #991b1b }",
  ".danger { background: #dc2626; color: white }",
  ".primary { background: #2563eb; color: #fff }",
  ".tag { background: #ede9fe; color: #5b21b6 }",
  ".ok { background: #dcfce7; color: #166534 }",
  ".ok { background: #16a34a; color: #fff }",
  ".warn { background: #fef3c7; color: #92400e }",
  ".warn { background: #facc15; color: #111 }",
  ".note { background: #eff6ff; color: #1e40af }",
  ".card { background: #fff; color: #111827 }",
  ".card { background: white; color: #6b7280 }",
  ".code { background: #0d1117; color: #e6edf3 }",
  ".chip { background: #e5e7eb; color: #374151 }",
  ".badge { background: #6b7280; color: #fff }",
  ".tooltip { background: rgba(0, 0, 0, 0.8); color: #fff }",
  ".hero { background: linear-gradient(135deg, #667eea, #764ba2); color: #fff }",
  ".pink { background: #db2777; color: #fff }",
  ".paper { background: #faf6ee; color: #3b2f2f }",
  ".tab { background: #111827; color: #fff }",
  ".soft { background: rgba(239, 68, 68, 0.1); color: #dc2626 }",
  ".teal { background: hsl(173 80% 40%); color: hsl(0 0% 100%) }",
  ".btn { background: #4f46e5 }\n.btn { color: #fff }",
  ".btn { background: var(--wb-accent); color: #fff }",
  ":root { --primary: #4f46e5; --on-primary: #fff }\n.btn { background: var(--primary); color: var(--on-primary) }",
  ":root { --brand: #0f766e; --card: #ffffff; --ink: #1f2937 }\n.a { background: var(--brand); color: #fff }\n.b { background: var(--card); color: var(--ink) }",
  ":root { --bad: #b91c1c; --bad-soft: #fee2e2 }\n.a { background: var(--bad-soft); color: var(--bad) }",
];

describe("a background and its text, replaced as told", () => {
  const places = PAIRS.flatMap((text) =>
    (["app-plain", "app-tsx", "product"] as const)
      .filter((surface) => surface === "app-plain" || !text.includes("--wb-"))
      .map((surface) => [surface, text] as const),
  );
  it.each(places)("reads in every theme on a %s page: %s", (surface, text) => {
    const after = followed(text, colors(text, surface));
    for (const pair of pairs(after)) {
      const { ratio, look } = read(after, pair, surface);
      expect(ratio, `${look}: ${pair.text} on ${pair.background}`).toBeGreaterThan(4.45);
    }
    expect(pairs(after).length).toBeGreaterThanOrEqual(Math.max(1, pairs(text).length));
    expect(colors(after, surface)).toEqual([]);
  });

  it.each([
    "bg-blue-600 text-white",
    "bg-purple-100 text-purple-900",
    "bg-indigo-600 text-white hover:bg-indigo-700",
    "bg-red-600 text-white",
    "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300",
    "bg-green-100 text-green-800",
    "bg-amber-100 text-amber-900",
    "bg-yellow-400 text-black",
    "bg-white text-gray-900 dark:bg-gray-900 dark:text-gray-100",
    "bg-gray-100 text-gray-500",
    "bg-gray-900 text-white",
    "bg-black/70 text-white",
    "bg-pink-500 text-white",
    "bg-sky-100 text-sky-700",
    "bg-emerald-600 text-white",
    "bg-[#4f46e5] text-[#fff]",
    "bg-primary text-white",
  ])("reads in every theme as classes: %s", (list) => {
    const after = followedClasses(`rounded ${list} p-2`);
    const text = classColor(after, "text")!;
    const { ratio, look } = least(text, classColor(after, "bg")!, "product");
    expect(ratio, `${look}: ${after}`).toBeGreaterThan(4.45);
    expect(after).not.toMatch(/dark:|gray|white|black|#/);
    expect(after.startsWith("rounded ") && after.endsWith(" p-2")).toBe(true);
  });

  it("pairs the classes of each branch, never one branch's with the other's", () => {
    const text =
      'const A = ({ on }) => <p className={`p-2 ${on ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600"}`}>x</p>;';
    const write = (surface: Surface) =>
      scan([{ path: "a.tsx", text }], { surface, rules: ["fixed-color"] }).findings.map(
        (f) => f.write,
      );
    expect(write("product")).toEqual([
      "bg-primary text-primary-foreground",
      "bg-primary text-primary-foreground",
      "bg-muted text-muted-foreground",
      "bg-muted text-muted-foreground",
    ]);
    const themed = text
      .replace("bg-blue-600 text-white", "bg-primary text-primary-foreground")
      .replace("bg-gray-100 text-gray-600", "text-muted-foreground");
    expect(scan([{ path: "a.tsx", text: themed }], { surface: "product" }).findings).toEqual([]);
  });

  it("does not take a rule for one place as the background of another", () => {
    const text =
      ".bar span { background: var(--wb-accent) }\n.stat span { color: var(--wb-muted) }\n.row span { color: #6b7280 }";
    const [found, ...more] = colors(text, "app-plain");
    expect(more).toEqual([]);
    expect(found!.todo).toMatch(/^check the background/);
  });

  it("finds the background in the rule for the same thing, around it, or in the page", () => {
    const text = (file: ScanFile[]) =>
      scan(file, { surface: "app-plain", rules: ["fixed-color"] }).findings.find((f) =>
        f.found.includes("#fff"),
      )?.write;
    const fill = ".btn { background: var(--wb-accent) }\n";
    expect(text([css(`${fill}.btn.big { color: #fff }`)])).toContain("var(--wb-accent-fg)");
    expect(text([css(`${fill}.btn .label { color: #fff }`)])).toContain("var(--wb-accent-fg)");
    expect(
      text([
        css(`${fill}.label { color: #fff }`),
        { path: "ui/index.html", text: '<a class="btn"><b class="label">Go</b></a>' },
      ]),
    ).toContain("var(--wb-accent-fg)");
  });

  it("says what to check when it cannot see the background", () => {
    for (const color of ["#fff", "#6b7280", "#b91c1c"]) {
      const [found] = colors(`.label { color: ${color} }`, "app-plain");
      expect(found!.write).toBeUndefined();
      expect(found!.todo).toMatch(/^check the background behind it first/);
    }
  });

  it("gives each fill its own text when one text serves several", () => {
    const text =
      ".b { color: #fff }\n.b.ok { background: #16a34a }\n.b.bad { background: #dc2626 }";
    const after = followed(text, colors(text, "app-plain"));
    expect(pairs(after)).toHaveLength(2);
    for (const pair of pairs(after))
      expect(read(after, pair, "app-plain").ratio).toBeGreaterThan(4.45);
  });

  it("answers the place itself when one variable was a background and a button's text", () => {
    const text =
      ":root { --white: #fff }\n.card { background: var(--white) }\n.btn { background: var(--wb-accent); color: var(--white) }";
    const [white, onButton] = colors(text, "app-plain");
    expect(white!.write).toBe("var(--wb-surface)");
    expect(onButton).toMatchObject({ line: 3, write: "color: var(--wb-accent-fg)" });
    expect(colors(followed(text, [white!]), "app-plain")).toHaveLength(1);
  });
});

describe("a colour's answer fits its place", () => {
  it("lets a page set the workbench's own variables, as the guide says", () => {
    expect(colors(":root { --wb-accent: #b45309 }", "app-plain")).toEqual([]);
  });

  it("never answers a variable with itself", () => {
    for (const surface of ["app-plain", "app-tsx"] as const)
      for (const f of colors(":root { --ui-accent: #b45309; --accent: #b45309 }", surface)) {
        const name = f.found.split(":")[0]!;
        expect(f.write).not.toBe(`var(${name})`);
      }
  });

  it("tells a canvas how to read a variable, and leaves one it was handed alone", () => {
    const drawn = 'const ctx = $("board").getContext("2d");\nctx.fillStyle = "#ddd";\n';
    expect(answers({ path: "ui/app.js", text: drawn }, "app-plain", "fixed-color")[0]).toMatch(
      /getComputedStyle\(.*getPropertyValue\("--wb-/,
    );
    const handed = 'export function draw(ctx) {\n  ctx.fillStyle = "#ddd";\n}\n';
    expect(answers({ path: "ui/draw.js", text: handed }, "app-plain", "fixed-color")).toEqual([]);
  });

  it("keeps a focus ring a ring and an inset edge an edge", () => {
    const [ring] = colors(".a:focus { box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.3) }", "app-plain");
    expect(ring!.write).toMatch(/0 0 0 3px .*--wb-accent/);
    const [edge] = colors(".a { box-shadow: inset 0 -1px 0 #ddd }", "app-plain");
    expect(edge!.write).toMatch(/inset 0 -1px 0 var\(--wb-border\)/);
    const [drop] = colors(".a { box-shadow: 0 10px 30px rgba(0, 0, 0, 0.2) }", "app-plain");
    expect(drop!.write).toContain("var(--ui-shadow-overlay)");
  });

  it("keeps a hover that differs from what it rests on", () => {
    const after = followedClasses("bg-gray-100 hover:bg-gray-200");
    const [rest, hover] = after.split(" ");
    expect(hover).toMatch(/^hover:bg-/);
    expect(hover).not.toBe(`hover:${rest}`);
    const text = ".row { background: #f3f4f6 }\n.row:hover { background: #e5e7eb }";
    const [a, b] = colors(text, "app-plain").map((f) => f.write);
    expect(a).not.toBe(b);
  });

  it("asks for the dark rule to go, not for a second set of variables", () => {
    const text = "@media (prefers-color-scheme: dark) { .a { background: #111; color: #eee } }";
    for (const f of colors(text, "app-plain"))
      expect(f.todo).toMatch(/^remove the rule.*by themselves/);
  });
});

it("writes a colour answer as declarations or as words, never something in between", () => {
  for (const text of PAIRS)
    for (const { write } of colors(text, "app-plain"))
      if (/^[a-z-]+: /.test(write ?? "")) expect(declarations(write!), write).not.toBeNull();
});

/** A state that changes one half of a pair leaves the other half on the wrong ground. */
describe("a state keeps its text readable", () => {
  const PRIMARY = ".primary { background: var(--wb-accent); color: var(--wb-accent-fg) }";
  const page = (sheet: string, body = '<button class="primary">Go</button>'): ScanFile[] => [
    css(sheet),
    { path: "ui/index.html", text: body },
  ];
  const found = (files: ScanFile[], surface: Surface = "app-plain") =>
    scan(files, { surface, rules: ["color-pair"] }).findings;

  it.each([
    ["only the background", `${PRIMARY}\n.primary:hover { background: var(--wb-hover) }`],
    ["only the text", `${PRIMARY}\n.primary:hover { color: var(--wb-fg) }`],
    ["when pressed", `${PRIMARY}\n.primary:active { background: var(--wb-surface) }`],
    ["when focused", `${PRIMARY}\n.primary:focus-visible { background: var(--wb-surface) }`],
    ["when off", `${PRIMARY}\n.primary:disabled { background: var(--wb-surface) }`],
    ["when off, by attribute", `${PRIMARY}\n.primary[disabled] { background: var(--wb-surface) }`],
    [
      "by a rule for every link",
      `${PRIMARY}\na:hover { background: var(--wb-hover) }\n.primary:hover { font-weight: 600 }`,
    ],
    [
      "by a stronger rule for every link",
      `${PRIMARY}\n.primary:hover { background: var(--wb-accent) }\na:hover:not(:disabled):not(.off) { background: var(--wb-hover) }`,
    ],
    ["when chosen", ".tab { color: var(--wb-muted) }\n.tab.on { background: var(--wb-accent) }"],
    [
      "when chosen, by attribute",
      '.tab { color: var(--wb-muted) }\n.tab[aria-selected="true"] { background: var(--wb-accent) }',
    ],
  ])("finds a change of %s", (_, sheet) => {
    // Only a control is ever `:disabled`.
    const tag = sheet.includes(":disabled {") ? "button" : "a";
    const [first, ...more] = found(page(sheet, `<${tag} class="primary">Go</${tag}>`));
    expect(first?.rule).toBe("color-pair");
    expect(first!.write ?? first!.todo).toMatch(/color: /);
    expect(more).toEqual([]);
  });

  it.each([
    PRIMARY,
    "button { background: var(--wb-accent); color: var(--wb-accent-fg) }",
    `${PRIMARY}\n.primary:hover { background: var(--wb-accent) }`,
    ".primary { background: #4f46e5; color: #fff }",
    ".primary { background: var(--wb-accent); color: var(--wb-accent-fg); font-weight: 600 }",
  ])("knows that /workbench-ui.css leaves a button its own colours: %s", (sheet) => {
    expect(found(page(sheet))).toEqual([]);
  });

  it("knows the background /workbench-ui.css gives a button without one", () => {
    // The light text is lost on the page's own surface.
    const [first, ...more] = found(page(".primary { color: var(--wb-accent-fg) }"));
    expect(first?.todo).toContain(
      "button.primary { background: var(--wb-accent); color: var(--wb-accent-fg) }",
    );
    expect(more).toEqual([]);
    expect(found(page(".primary { color: var(--wb-accent) }"))).toEqual([]);
  });

  it("knows the shared sheet's rule for buttons as it is written", () => {
    const base = readFileSync(
      new URL("../../../packages/web/public/workbench-ui.css", import.meta.url),
      "utf8",
    );
    const { selector, background } = BASE_BUTTON;
    expect(base).toMatch(
      new RegExp(`\\n${escaped(selector)} \\{[^}]*background: ${escaped(background)};`),
    );
  });

  it("offers a state that can be read in every theme", () => {
    for (const state of [":hover", ":active", ":disabled"])
      for (const back of ["--wb-hover", "--wb-surface", "--wb-canvas"]) {
        const sheet = `a.primary { background: var(--wb-accent); color: var(--wb-accent-fg) }\na.primary${state}:not(.x) { background: var(${back}) }`;
        const after = followed(sheet, found([css(sheet)]));
        expect(pairs(after)).toHaveLength(2);
        for (const pair of pairs(after))
          expect(read(after, pair, "app-plain").ratio, pair.text).toBeGreaterThan(4.45);
      }
  });

  it.each([
    "bg-primary text-primary-foreground hover:bg-accent",
    "bg-primary text-primary-foreground hover:text-foreground",
    "bg-muted text-foreground data-[state=active]:bg-primary",
    "bg-primary text-primary-foreground disabled:bg-muted",
  ])("finds it in classes: %s", (list) => {
    const text = `const A = () => <p className="${list}">a</p>;`;
    const [first, ...more] = found([{ path: "a.tsx", text }], "product");
    expect(first!.write).toMatch(/^(\S+:)bg-\S+ \1text-\S+$/);
    expect(more).toEqual([]);
    const after = text.replace(first!.found.split(" ").at(-1)!, first!.write!);
    expect(found([{ path: "a.tsx", text: after }], "product")).toEqual([]);
  });

  it.each([
    `${PRIMARY}\n.primary:hover { background: var(--wb-accent); opacity: 0.9 }\nbutton.primary:hover:not(:disabled) { background: var(--wb-accent) }`,
    ".row { color: var(--wb-fg) }\n.row:hover { background: var(--wb-hover) }",
    ".row { color: var(--wb-muted) }\n.row:hover { color: var(--wb-fg) }",
    `${PRIMARY}\nbutton.primary:hover:not(:disabled) { background: var(--wb-hover); color: var(--wb-fg) }`,
    `${PRIMARY}\nbutton:not(.primary):hover { background: var(--wb-hover) }\nbutton.primary:hover:not(:disabled) { background: var(--wb-accent) }`,
    ".bar { background: var(--wb-border) }\n.bar.on { background: var(--wb-accent) }",
  ])("leaves a state that can be read alone: %s", (sheet) => {
    expect(found(page(sheet, '<button class="primary">Go</button><i class="bar on"></i>'))).toEqual(
      [],
    );
  });

  it.each([
    "bg-primary text-primary-foreground hover:bg-primary/90",
    "text-muted-foreground hover:bg-accent hover:text-foreground",
    "bg-muted text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground",
  ])("leaves classes that can be read alone: %s", (list) => {
    expect(
      found([{ path: "a.tsx", text: `const A = () => <p className="${list}">a</p>;` }], "product"),
    ).toEqual([]);
  });
});

describe("answers that keep what a page means", () => {
  const said = (text: string) =>
    colors(text, "app-plain")
      .filter((f) => f.write !== undefined)
      .map((f) => `${f.found.split(":")[0]!} ${f.write}`);

  it.each([
    // a layer that covers the page, in a deep blue
    [
      ".modal{position:fixed;inset:0;background:rgba(9,30,66,.54)}",
      ["background background: var(--ui-overlay-backdrop)"],
    ],
    // a deep blue-grey is ink, not information
    [
      ".col{background:#f7f8f9;color:#172b4d}",
      ["background background: var(--wb-surface); color: var(--wb-fg)"],
    ],
    [
      ".a{background:#fff;color:#1d4ed8}",
      ["background background: var(--wb-canvas); color: var(--wb-tone-info-fg)"],
    ],
    // the hovered button is the same button, however light it turns
    [
      ".next{background:#38bdf8;color:#0f172a}.next:hover{background:#7dd3fc}",
      [
        "background background: var(--wb-accent); color: var(--wb-accent-fg)",
        "background background: var(--ui-accent-hover, var(--wb-accent)); color: var(--wb-accent-fg)",
      ],
    ],
    // a hover is a hover, however faint it was drawn
    [
      ".row{background:#fff}.row:hover{background:#f9fafb}",
      ["background background: var(--wb-surface)", "background background: var(--wb-hover)"],
    ],
    // unless it is turned inside out
    [
      ".next{background:#4f46e5;color:#fff}.next:hover{background:#fff;color:#4f46e5}",
      [
        "background background: var(--wb-accent); color: var(--wb-accent-fg)",
        "background background: var(--wb-canvas); color: var(--wb-tone-info-fg)",
      ],
    ],
    // a faint pink under red text is red
    [
      ".b{background:#fff;color:#ef476f}.b:hover{background:#ffe5ec}",
      [
        "background background: var(--wb-canvas); color: var(--wb-tone-danger-fg)",
        "background background: var(--wb-tone-danger-bg)",
      ],
    ],
    // the text of `:is(button, a.btn)` is the text of both
    [
      ":is(button,a.btn){background:#7c3aed;color:#fff}.danger{background:crimson}",
      [
        "background background: var(--wb-accent); color: var(--wb-accent-fg)",
        "background background: var(--wb-tone-danger-fg); color: var(--wb-canvas)",
      ],
    ],
    // the line under the open tab is as strong as its text
    [".tab.on{color:#111;border-bottom:2px solid #111}", ["border-bottom currentColor"]],
    [".box{color:#111;border:1px solid #ddd}", ["border var(--wb-border)"]],
  ])("%s", (text, expected) => {
    expect([...new Set(said(text))]).toEqual(expected);
  });

  const worn = (list: string, inside = "x") =>
    scan(
      [{ path: "ui/a.tsx", text: `const A = ({ on }) => <li className={${list}}>${inside}</li>;` }],
      { surface: "app-tsx", rules: ["fixed-color"] },
    ).findings.map((f) => `${f.found} => ${f.write ?? "look"}`);

  it("never takes one branch's background for the other branch's text", () => {
    const FG = "text-(--ui-accent-fg)";
    expect(
      worn('`p-2 ${on ? "bg-indigo-600 text-white" : "hover:bg-gray-50 text-gray-900"}`'),
    ).toEqual([
      `bg-indigo-600 text-white => bg-(--ui-accent) ${FG}`,
      `bg-indigo-600 text-white => bg-(--ui-accent) ${FG}`,
      "hover:bg-gray-50 => hover:bg-(--ui-fill-neutral)",
      "text-gray-900 => text-(--ui-fg)",
    ]);
    // the same with a part that is only there sometimes
    expect(worn('cn("text-gray-900", on && "bg-indigo-600 text-white")')).toEqual([
      "text-gray-900 => text-(--ui-fg)",
      `bg-indigo-600 text-white => bg-(--ui-accent) ${FG}`,
      `bg-indigo-600 text-white => bg-(--ui-accent) ${FG}`,
    ]);
    // a background that is always there serves every branch
    expect(worn('`bg-indigo-600 ${on ? "text-white" : "text-indigo-200"}`')).toEqual([
      `bg-indigo-600 => bg-(--ui-accent) ${FG}`,
      `text-white => ${FG}`,
      `text-indigo-200 => ${FG}`,
    ]);
    // a text that is always there meets a background that is not
    expect(worn('`text-gray-900 ${on ? "bg-indigo-600" : ""}`')).toContain("text-gray-900 => look");
  });

  it("does not trust a background that comes and goes under a child's text", () => {
    const child = '<b className="text-gray-900">y</b>';
    const last = (list: string) => worn(list, child).at(-1);
    expect(last('on ? "bg-indigo-600 text-white" : "p-2"')).toBe("text-gray-900 => look");
    expect(last('on ? "bg-gray-100" : "bg-white"')).toBe("text-gray-900 => text-(--ui-fg)");
    expect(last('"bg-indigo-600"')).toBe("text-gray-900 => text-(--ui-accent-fg)");
  });

  it("names the whole gradient, and leaves a page's own background to its own rule", () => {
    expect(worn('"bg-gradient-to-br from-indigo-500 to-purple-500 text-white"')[0]).toBe(
      "bg-gradient-to-br from-indigo-500 to-purple-500 text-white => bg-(--ui-accent) text-(--ui-accent-fg)",
    );
    expect(worn('"min-h-screen bg-gray-50 p-2"')).toEqual([]);
    expect(worn('{ x: 1 }} style={{ minHeight: "100vh", background: "#fafafa" }')).toEqual([]);
  });

  it("knows the text a button has from `:is()`", () => {
    const text =
      "<style>:is(button,a.btn){background:#7c3aed;color:#fff}.danger{background:crimson}</style><button class=danger>x</button>";
    const { findings } = scan([{ path: "ui/index.html", text }], {
      surface: "app-plain",
      rules: ["fixed-color", "color-pair"],
    });
    expect(findings.filter((f) => f.rule === "color-pair" && /page's/.test(f.found))).toEqual([]);
  });

  it("asks for one size, not two, where text is both small and in px", () => {
    const file = css(".pill{font-size:11px}\n.note{font-size:13px}");
    const { findings } = scan([file], {
      surface: "app-plain",
      rules: ["small-text", "px-text"],
    });
    expect(findings.map((f) => `${f.line} ${f.write}`).sort()).toEqual([
      "1 0.75rem",
      "1 0.75rem",
      "2 0.8125rem",
    ]);
    const classes = scan(
      [
        {
          path: "ui/a.tsx",
          text: 'const A = () => <p className="text-[11px]"><b className="text-[13px]" /></p>;',
        },
      ],
      { surface: "app-tsx", rules: ["small-text", "px-text"] },
    );
    expect(classes.findings.map((f) => f.write).sort()).toEqual([
      "text-[0.8125rem]",
      "text-xs",
      "text-xs",
    ]);
  });
});

it.each(["height: 1px", "inline-size: 2px", "content: none; width: 1px"])(
  "leaves a line drawn as a background in the line's colour: %s",
  (size) => {
    const rules = (sep: string) =>
      scan(
        [
          {
            path: "ui/style.css",
            text: `:root { --line: #e5e5e5 }\n.a { border: 1px solid var(--line) }\n.b { border-top: 1px solid var(--line) }\n.sep { ${sep}; background: var(--line) }`,
          },
        ],
        { surface: "app-plain", rules: ["fixed-color"] },
      ).findings.map((f) => f.line);
    expect(rules(size)).toEqual([1]);
    expect(rules("height: 40px")).toEqual([1, 4]);
  },
);
