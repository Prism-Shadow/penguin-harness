/** Every name a message tells someone to write is one that exists where they will write it. */
import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { RULES, scan, type Surface } from "../src/index.js";
import { WB_VARIABLES } from "../src/rules/color.js";
import { COMPONENTS, WIDGETS } from "../src/rules/controls.js";

const root = resolve(import.meta.dirname, "../../..");
const sources = (pattern: string) =>
  globSync(pattern, { cwd: root, exclude: (path) => path.includes("node_modules") })
    .map((path) => readFileSync(resolve(root, path), "utf8"))
    .join("\n");
const variables = (css: string) =>
  new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]!));
const exported = (code: string) => {
  const names = new Set<string>();
  for (const m of code.matchAll(/\bexport (?:declare )?(?:function|const|class) (\w+)/g))
    names.add(m[1]!);
  for (const m of code.matchAll(/\bexport \{([^}]*)\}/g))
    for (const name of m[1]!.split(","))
      names.add(
        name
          .trim()
          .split(/\s+as\s+/)
          .at(-1)!,
      );
  return names;
};

const workbench = variables(
  readFileSync(resolve(root, "packages/web/public/workbench-ui.css"), "utf8"),
);
const ui = variables(sources("packages/kit/src/themes/modern/*.css"));
const kit = variables(sources("packages/kit/src/styles/*.css"));
const uiExports = exported(sources("packages/ui/src/**/*.{ts,tsx}"));
const kitExports = exported(sources("packages/kit/src/**/*.{ts,tsx}"));
const productExports = new Set([
  ...kitExports,
  ...exported(sources("packages/web/src/**/*.{ts,tsx}")),
  ...exported(sources("library/*/src/web/**/*.{ts,tsx}")),
]);

/** What a rule can answer with: its standing advice, and what it writes for its own bad example. */
const answers = (surface: Surface) =>
  RULES.flatMap((rule) => {
    const { surface: at, ...file } = rule.bad;
    const written = at === surface ? scan([file], { surface }).findings.map((f) => f.write) : [];
    return [rule.instead[surface], ...written].filter((text) => text !== undefined);
  }).join("\n");
const named = (text: string) =>
  [...text.matchAll(/(?:var\(|-\()(--[\w-]+)/g)].map((match) => match[1]!);
const components = (text: string) => [...text.matchAll(/<([A-Z]\w+)/g)].map((match) => match[1]!);

it("knows the variables of the workbench stylesheet, all of them", () => {
  const own = [...workbench].filter((name) => name.startsWith("--wb-")).sort();
  expect([...WB_VARIABLES].sort()).toEqual(own);
});

describe("the names in the answers", () => {
  it.each([
    ["app-plain", (name: string) => workbench.has(name) || ui.has(name), uiExports],
    ["app-tsx", (name: string) => ui.has(name), uiExports],
    ["product", (name: string) => kit.has(name) || ui.has(name), productExports],
  ] as const)("exist on a %s page", (surface, set, exports) => {
    const text = answers(surface);
    expect(named(text).filter((name) => !set(name))).toEqual([]);
    expect(components(text).filter((name) => !exports.has(name))).toEqual([]);
  });

  it("ask a standalone page for nothing of ours", () => {
    const text = answers("standalone");
    expect(named(text).filter((name) => /^--(wb|ui)-/.test(name))).toEqual([]);
    expect(components(text)).toEqual([]);
  });
});

it("sends a raw element to a component its library exports", () => {
  for (const table of [COMPONENTS, WIDGETS]) {
    expect(Object.values(table.product).filter((name) => !kitExports.has(name))).toEqual([]);
    expect(Object.values(table["app-tsx"]).filter((name) => !uiExports.has(name))).toEqual([]);
  }
});

it("names the kit's own colours, layers and durations", () => {
  const { findings } = scan(
    [
      {
        path: "a.tsx",
        text: [
          "bg-gray-100 text-gray-500 text-gray-900 border-gray-200 bg-white bg-gray-400",
          "text-red-600 bg-amber-50 text-emerald-700 text-sky-600 text-violet-600 ring-gray-400",
        ]
          .map((list, i) => `export const c${i} = "${list}";`)
          .join("\n"),
      },
    ],
    { surface: "product" },
  );
  const colors = findings.map((f) => /^(?:bg|text|border|ring)-([a-z-]+)/.exec(f.write!)![1]!);
  expect(colors).toHaveLength(12);
  expect(colors.filter((name) => !kit.has(`--${name}`))).toEqual([]);
  const layers = readFileSync(resolve(root, "packages/kit/src/themes/layers.css"), "utf8");
  for (const name of ["sticky", "raised", "menu"]) expect(layers).toContain(`--z-index-${name}:`);
});

it("keeps a class's states in the answer, and drops `dark:`", () => {
  const answer = (token: string) =>
    scan([{ path: "a.tsx", text: `export const A = () => <p className="flex ${token}">a</p>;` }], {
      surface: "product",
    }).findings[0]!.write;
  expect(answer("hover:text-gray-900")).toBe("hover:text-foreground");
  expect(answer("dark:hover:bg-gray-800/60")).toBe("hover:bg-accent");
  expect(answer("bg-amber-500/15")).toBe("bg-warning/10");
  expect(answer("bg-gray-500/10")).toBe("bg-accent");
  expect(answer("bg-gray-400 text-white")).toBe("bg-muted-foreground text-background");
});
