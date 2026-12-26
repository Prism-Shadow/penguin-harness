/**
 * The de-slop rules (K-redesign §3) over `packages/ui/src`.
 *
 * The W0 drafts copied the tells killaislop.com catalogues — an ambient gradient behind glass,
 * radius that eases on hover, a terminal costume, one-hue status boxes, 10–11 px uppercase
 * micro-titles, a tinted stop button — and none of them fails a type check or a contract test.
 * Each rule §3 marks as a guard is a check in `src/testing/deslop.ts`; this suite runs every one
 * over the package's markup (`.ts`, `.tsx`) and stylesheets, and the web app's suite runs the same
 * checks over `packages/web/src` with its own allowlist.
 *
 * The package holds itself to the rules outright. Where a rule names a home — the one spinner
 * file, the motion files, the pulse of a dot or a skeleton — it is in {@link POLICY}; an occurrence
 * a later wave removes goes in {@link ALLOWLIST} with that wave, and only the chart marks' label
 * sizes and the facts line's middle dot (moved in from the web app with its W10 entry) are there —
 * beside the one allowance that is not on its way out: Doodle's press, which the owner let that
 * pack alone go past the rules for (2026-11-17).
 *
 * A rule with nothing to read on this branch is a named skip, never a pass: the markup rules wait
 * for the first `.tsx` (the screens, #763; the modules, #764; the components, W1), and the
 * component rules (15, 16, 22) name the components they read and skip while none exists.
 * The rules §3 leaves to review — two badges per row, spacing steps per kind of child, nesting
 * across components, copy voice — are not here; the frontend skill carries them.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { THEME_MODES } from "../src/tokens";
import {
  DESLOP_CHECKS,
  DESLOP_RULE_NUMBERS,
  DESLOP_RULES,
  LABEL_COMPONENTS,
  PAGE_HEADER_COMPONENTS,
  TABULAR_COMPONENTS,
  THEMES_DIR,
  allowlistProblems,
  analyzeFile,
  analyzePack,
  deslopHits,
  isClassShaped,
  matchesPolicyPath,
  modeDeclarations,
  packFolders,
  packRuleHits,
  parseClassToken,
  readPackSources,
  scanSourceRoots,
  unscannedRoots,
} from "../src/testing";
import type {
  DeslopAllowlist,
  DeslopPolicy,
  DeslopRule,
  PackRule,
  SourceFile,
  ThemeFileAnalysis,
} from "../src/testing";
import { REPO_ROOT, SRC_DIR } from "./helpers/paths";

/** The homes §3 names. Bare file names match wherever the file lands. */
const POLICY: DeslopPolicy = {
  // Rule 1: the chevron rotates; the sheet, the launcher fan and the drawer move.
  // site-prose.css turns a <details> marker the way the chevron turns.
  transformMotion: ["chevron.tsx", "sheet.tsx", "launcher.tsx", "drawer.tsx", "site-prose.css"],
  // Rule 1: the `data-layout-motion` rule in the theme foundation transitions a width or a grid
  // row on the theme's layout tokens; site.css owns the public header pill and mobile fold.
  layoutMotion: ["theme.css", "site.css"],
  // Rule 3: keyframe-driven entrances longer than 200 ms. None in the package yet: the presence,
  // reveal and layout rules in theme.css read their own tokens (`--ui-dur-enter`, …), which the
  // rule does not judge — it holds STATE transitions (hover, press, selection) to 120–200 ms.
  entranceMotion: [],
  // Rule 6: the dot's live pulse and the streaming caret. A placeholder block breathes in the
  // theme sheet (`[data-skeleton]`), on the theme's live timing.
  pulseHomes: ["dot.tsx", "streaming-caret.tsx"],
  // Rule 11: the one Spinner (K-redesign §5.1).
  spinnerHomes: ["components/icons/spinner/spinner.tsx"],
  // Rule 20: tokens only; hex colours in the identity palettes: the avatars' (the letter tiles',
  // the Agent mascot's) and the app icons' (an app's icon keeps its own colours in every theme).
  // The swatches a picker paints for a theme and its presets live in each pack's manifest
  // (`pack.json`), which is data, not source.
  tokensOnly: true,
  hexHomes: ["avatar.ts", "agent-palette.ts", "app-art-palette.ts"],
};

/**
 * Occurrences a named wave removes, by root-relative path. The chart marks set their axis and
 * value labels at 9 and 11 px: raising every chart's type to the 12px floor moves each plot's
 * label strides and padding, so it waits for the chart wave that re-lays them out.
 */
const ALLOWLIST: DeslopAllowlist = {
  "components/charts/marks/marks.tsx": { 23: [2, "chart type size"] },
  // The facts line's middle dot came over from the Plugins page with the line itself
  // (web's plugin-detail.tsx entry shrank by one); it leaves with that page's other dots.
  "components/data/meta-line/meta-line.tsx": { 24: [1, "W10"] },
  // Doodle, by the owner's allowance and not on its way out (2026-11-17; `ALLOWED` below names
  // the pack rules the same recipes go past). Rule 2: a capsule gives under the finger, Material
  // 3 Expressive's press, while it is held down and never on hover. Its paper is flat, as every
  // pack's is: the dot grid and the cut paper the first cut laid there are gone (the owner, the
  // same day), and rule 18 holds for Doodle again.
  "themes/doodle/recipes.css": { 2: [1, "Doodle: Material 3's press"] },
};

/** Not UI: the test machinery spells the patterns the rules look for, and hooks.ts is a list. */
const NOT_UI = ["testing/", "hooks.ts"];

const SCAN = scanSourceRoots({ ui: SRC_DIR }, { repoRoot: REPO_ROOT });
const ACTIVE = SCAN.files.filter((file) => !matchesPolicyPath(file.rel, NOT_UI));
const relOf = (id: string) => id.slice("packages/ui/src/".length);

const MARKUP = /\.tsx?$/;
const hasTsx = ACTIVE.some((file) => file.name.endsWith(".tsx"));

/** Why a rule has nothing to read here yet, or null when it does. */
function nothingToRead(rule: DeslopRule, surface: "markup" | "stylesheet"): string | null {
  const active = ACTIVE.filter((f) => (surface === "markup" ? MARKUP : /\.css$/).test(f.name));
  if (surface === "stylesheet") return active.length > 0 ? null : "no stylesheet to read";
  if (rule === 21) {
    return active.some((f) => /^strings.*\.ts$/.test(f.name)) ? null : "no strings dictionary yet";
  }
  if (!hasTsx) {
    return "no .tsx under packages/ui/src yet — the screens (#763), the modules (#764) and the W1 components are read when they land";
  }
  const named =
    rule === 15
      ? TABULAR_COMPONENTS
      : rule === 16
        ? LABEL_COMPONENTS
        : rule === 22
          ? PAGE_HEADER_COMPONENTS
          : null;
  if (named !== null) {
    const found = active.some((f) => analyzeFile(f).components.some((c) => named.includes(c.name)));
    if (!found) return `no ${named.join(" / ")} component yet`;
  }
  return null;
}

describe("de-slop rules over packages/ui/src", () => {
  it("scans the package source, and every allowlisted file is in it", () => {
    expect(unscannedRoots(SCAN)).toEqual([]);
    expect(Object.keys(ALLOWLIST).filter((rel) => !ACTIVE.some((f) => f.rel === rel))).toEqual([]);
  });

  for (const rule of DESLOP_RULE_NUMBERS) {
    for (const surface of ["markup", "stylesheet"] as const) {
      if (!DESLOP_CHECKS.some((c) => c.rule === rule && c.surface === surface)) continue;
      const title = `rule ${rule}: ${DESLOP_RULES[rule]} (${surface === "markup" ? "markup" : "stylesheets"})`;

      const extension = surface === "markup" ? MARKUP : /\.css$/;
      const reason = nothingToRead(rule, surface);
      if (reason !== null) {
        it.skip(`${title} — PENDING: ${reason}`, () => {});
        continue;
      }
      it(title, () => {
        const hits = deslopHits(
          ACTIVE.filter((f) => extension.test(f.name)),
          rule,
          POLICY,
          surface,
        );
        // Each surface answers for its own files' entries only.
        const allowed = Object.fromEntries(
          Object.entries(ALLOWLIST).filter(([rel]) => extension.test(rel)),
        );
        expect(
          allowlistProblems(hits, rule, allowed, (hit) => relOf(hit.file)),
          `K-redesign §3 rule ${rule}: ${DESLOP_RULES[rule]}.`,
        ).toEqual([]);
      });
    }
  }
});

describe("the cleanliness rules over every pack folder (R1, R2, R5–R11)", () => {
  /**
   * What each built-in pack's stylesheets held when the rules came in, by pack file and rule: a
   * pack may lose a hit, never gain one, and an entry shrinks in the change that removes a hit. A
   * pack not listed here — every pack after these three — holds none.
   */
  const HELD: Readonly<Record<string, Partial<Record<PackRule, number>>>> = {
    // Console: its tree's `└` and block marks on a step's mark slot, its label and notice set
    // on the small rung, its own row and field spacing, and its mono, tracked, crisp chart.
    "geek/recipes.css": { R5: 3, R7: 15, R9: 7 },
    // Frost, the base: its dialog, menu, shell, tree and field spacing and its tight display
    // tracking, the floating notice's shadows, the area fade under a line, the tab bar's ease.
    "modern/recipes.css": { R7: 14, R8: 3, R9: 2, R11: 1 },
  };

  /**
   * What the owner let one pack go past, by pack file and rule, each with its count and what it
   * is for. Doodle was redrawn after Material 3 and M3 Expressive, boldly, and in Doodle alone
   * (2026-11-17: 「我让你做卡通的主题包按照 https://m3.material.io/ 重新设计元素…背景也可以不要用单色」).
   * The counts are exact, like `HELD`'s, so the allowance never widens by itself; a pack not
   * listed here is allowed nothing, and an imported pack is still held to no hit at all. The
   * allowance shrank the same day: the owner found the first cut's yellow fills and dotted paper
   * ugly, so the paper is flat and the current row is a fill — three R1 hits and both R6 hits are
   * gone.
   */
  const ALLOWED: Readonly<
    Record<string, Partial<Record<PackRule, readonly [count: number, what: string]>>>
  > = {
    "doodle/recipes.css": {
      // An Agent's avatar is cut to a cookie, one of M3 Expressive's shapes.
      R1: [1, "the avatar's cookie"],
      // New chat is Material 3's extended FAB: a taller row with room under it.
      R7: [2, "the primary action's height and the room under it"],
    },
  };

  const probe = (css: string) =>
    packRuleHits([{ file: "recipes.css", css, layer: "ui-theme" }]).map((hit) => hit.rule);

  it("recognise each shape they refuse, and pass the ones they allow — exercised on known sources", () => {
    const x = ':root[data-theme="x"]';
    expect(probe(`${x} .ui-frame { background-image: url("art/paper.png"); }`)).toEqual(["R1"]);
    expect(probe(`${x} .ui-glass { background-image: url("art/slip.png"); }`)).toEqual([]);
    expect(probe(`${x} .ui-frame { clip-path: polygon(0 0, 100% 0, 50% 100%); }`)).toEqual(["R1"]);
    // An image or a shape laid through a private property is read through it.
    const pen = `${x} { --_pen: url("data:image/png;base64,AA=="); --_cut: shape(from 0 0, close); }`;
    expect(probe(`${pen} ${x} .ui-frame { border-image: var(--_pen) 9 / 9px; }`)).toEqual(["R1"]);
    expect(probe(`${pen} ${x} .ui-frame { clip-path: var(--_cut); }`)).toEqual(["R1"]);
    expect(
      probe(`${pen} ${x} .ui-edge { border-image: var(--_pen) 9; clip-path: var(--_cut); }`),
    ).toEqual([]);
    expect(
      probe(`${pen} ${x} section[aria-live] .ui-notice { border-image: var(--_pen) 9; }`),
    ).toEqual([]);
    expect(probe(`${x} .ui-edge { box-shadow: 0 0 0 1px red; }`)).toEqual(["R8"]);
    expect(probe(`${x} .row::before { content: ""; border-left: 2px solid; }`)).toEqual(["R5"]);
    expect(probe(`${x} .ui-tree [data-depth]::before { content: ""; }`)).toEqual([]);
    expect(probe(`${x} .row::after { content: none; }`)).toEqual([]);
    expect(probe(`${x} [aria-current="page"] { outline: 2px solid; color: red; }`)).toEqual([
      "R6",
      "R8",
    ]);
    expect(probe(`${x} .ui-activity:not([data-state="error"]) .mark { color: red; }`)).toEqual([]);
    expect(probe(`${x} .ui-activity[data-state="done"] .label { transform: none; }`)).toEqual([
      "R6",
    ]);
    expect(probe(`${x} .title { font-size: 1.1rem; padding-inline: 2px; }`)).toEqual(["R7", "R7"]);
    expect(probe(`${x} .ui-notice { box-shadow: 0 1px 0 red; }`)).toEqual(["R8"]);
    expect(probe(`${x} button:focus-visible { outline: 2px solid; }`)).toEqual([]);
    expect(
      probe(`${x} .ui-chart rect { fill: url(#hatch); filter: blur(1px); stroke: red; }`),
    ).toEqual(["R9", "R9"]);
    expect(probe(`${x}.dark .row { color: red; }`)).toEqual(["R10"]);
    expect(probe(`${x} .row { color: blue; } ${x}.dark .row { color: red; }`)).toEqual([]);
    expect(probe(`${x} .row:hover { transition: color 150ms; }`)).toEqual(["R11"]);
    expect(probe(`${x} .ui-live { animation-duration: 1s; }`)).toEqual([]);
    // A wait's blocks are its drawing: a pack may mask, overlay and move them, and nothing else.
    const wait = `${x} .ui-waiting [data-skeleton]`;
    expect(probe(`${wait} { mask-image: url("w.svg"); animation: draw 2s; }`)).toEqual([]);
    expect(probe(`${wait}::after { content: ""; border-right: 1px solid; }`)).toEqual([]);
    expect(probe(`${x} .ui-waiting::before { content: ""; background: url("w.svg"); }`)).toEqual([
      "R1",
      "R5",
    ]);
    expect(probe(`${x} { --ui-canvas: #fff; }`)).toEqual([]);
    expect(probe("@keyframes x-wobble { from { padding: 1px; } }")).toEqual([]);
  });

  for (const id of packFolders()) {
    it(`${id}: adds nothing the rules refuse past what it held when they came in, or was allowed`, () => {
      const hits = packRuleHits(readPackSources(join(THEMES_DIR, id)));
      const counts: Record<string, Partial<Record<PackRule, number>>> = {};
      for (const hit of hits) {
        const file = (counts[`${id}/${hit.file}`] ??= {});
        file[hit.rule] = (file[hit.rule] ?? 0) + 1;
      }
      const held = Object.fromEntries(
        [
          ...Object.entries(HELD),
          ...Object.entries(ALLOWED).map(
            ([file, rules]) =>
              [
                file,
                Object.fromEntries(Object.entries(rules).map(([rule, [count]]) => [rule, count])),
              ] as const,
          ),
        ].filter(([file]) => file.startsWith(`${id}/`)),
      );
      expect(
        counts,
        hits.map((hit) => `\n  ${id}/${hit.file}:${hit.line} ${hit.rule} ${hit.found}`).join(""),
      ).toEqual(held);
    });
  }
});

describe("theme values the rules reach", () => {
  // §2.4: a theme may uppercase its h1 (through .ui-display) and h6, the group-label rung
  // (through .ui-eyebrow); nothing between is uppercased. Headings are set in the theme's chrome
  // face (`--ui-font-ui`), its reading face or its display face — never in `--ui-font-mono`, the
  // DATA face, and never in a literal monospace stack. A theme may set its chrome face in a
  // monospaced family (Console did from 2026-09-19 to 2026-09-30), and that is the one door: a
  // heading rung reaches a mono face only by reading `--ui-font-ui`, so a theme that wants mono
  // titles says so once, in the face, and a component still never writes `font-mono` on a label
  // (rule 16). The reading face stays proportional in every theme: prose is not set in mono.
  // Every pack folder, not the registry's list: a pack's values are held to the rules the moment
  // its folder exists.
  const themes = packFolders().map((id) => {
    const analysis: ThemeFileAnalysis | null = analyzePack(id);
    return { id, rel: `themes/${id}/`, analysis };
  });
  const MONO = /--ui-font-mono|monospace/;
  for (const { id, rel, analysis } of themes) {
    const title = `${rel}: h2–h5 not uppercased, no heading in the data face, prose not mono (rules 14, 16)`;
    if (analysis === null || analysis.isStub) {
      it.skip(`${title} — PENDING: the theme file is still a stub`, () => {});
      continue;
    }
    it(title, () => {
      const problems: string[] = [];
      for (const mode of THEME_MODES) {
        const values = modeDeclarations(analysis, mode);
        for (const level of [1, 2, 3, 4, 5, 6]) {
          const transform = values.get(`--ui-h${level}-transform`);
          if (level >= 2 && level <= 5 && transform !== undefined && transform !== "none") {
            problems.push(`${id} ${mode}: --ui-h${level}-transform is ${transform}`);
          }
          const font = values.get(`--ui-h${level}-font`) ?? "";
          if (MONO.test(font)) {
            problems.push(`${id} ${mode}: --ui-h${level}-font is ${font}`);
          }
        }
        const reading = values.get("--ui-font-sans") ?? "";
        if (MONO.test(reading) || /--ui-font-ui/.test(reading)) {
          problems.push(`${id} ${mode}: --ui-font-sans (the reading face) is ${reading}`);
        }
      }
      expect(problems).toEqual([]);
    });
  }
});

describe("the rule checks, on known shapes", () => {
  const file = (rel: string, text: string): SourceFile => ({
    root: "ui",
    rel,
    id: `packages/ui/src/${rel}`,
    path: `/virtual/${rel}`,
    name: rel.slice(rel.lastIndexOf("/") + 1),
    text,
  });
  /** What each rule reports for a snippet, as `rule:found`. */
  const found = (rel: string, text: string, policy: DeslopPolicy = POLICY) =>
    DESLOP_RULE_NUMBERS.flatMap((rule) =>
      deslopHits([file(rel, text)], rule, policy).map((hit) => `${rule}:${hit.found}`),
    );
  const tsx = (jsx: string, policy: DeslopPolicy = POLICY) =>
    found("screens/probe.tsx", `export function Probe() { return ${jsx}; }`, policy);
  /** The web app's reading of rule 20: palette classes are not refused, so other rules show alone. */
  const PALETTE_OK: DeslopPolicy = { ...POLICY, tokensOnly: false };

  it("tell class strings from prose, and split variants from the utility", () => {
    expect(isClassShaped("hover:scale-105")).toBe(true);
    expect(isClassShaped("[&>svg]:size-4")).toBe(true);
    expect(isClassShaped("uppercase")).toBe(true);
    expect(isClassShaped("Uppercase")).toBe(false);
    expect(isClassShaped("letters.")).toBe(false);
    expect(isClassShaped("sm")).toBe(false);
    expect(parseClassToken("dark:hover:!bg-gray-800")).toEqual({
      variants: ["dark", "hover"],
      utility: "bg-gray-800",
    });
    expect(parseClassToken("[&_[role=tab]]:text-fg")).toEqual({
      variants: ["[&_[role=tab]]"],
      utility: "text-fg",
    });
    // A dictionary sentence is not classes; a lookup table is.
    expect(
      found("strings.ts", 'export const S = { hint: "Names are shown in uppercase" };'),
    ).toEqual([]);
    expect(found("parts.ts", 'export const LABEL = "text-xs uppercase";')).toEqual([
      "14:uppercase",
    ]);
    // Comments and interpolation-adjacent fragments are never read.
    expect(
      found("parts.ts", "// transition-all\nexport const c = (n: number) => `duration-${n}`;"),
    ).toEqual([]);
  });

  it("rule 1 — transition properties", () => {
    expect(tsx('<i className="transition-all" />')).toEqual(["1:transition-all"]);
    expect(tsx('<i className="transition" />')).toEqual(["1:transition"]);
    expect(tsx('<i className="transition-[width]" />')).toEqual(["1:transition-[width]"]);
    expect(tsx('<i className="transition-transform" />')).toEqual(["1:transition-transform"]);
    expect(
      found(
        "components/chevron.tsx",
        'export const C = () => <i className="transition-transform" />;',
      ),
    ).toEqual([]);
    expect(
      tsx('<i className="transition-colors transition-opacity transition-[color,opacity]" />'),
    ).toEqual([]);
    expect(
      found(
        "x.css",
        ".a { transition: all 150ms; }\n.b { transition: 150ms ease; }\n.c { transition: color 150ms, opacity 150ms; }",
      ),
    ).toEqual(["1:transition: all", "1:transition: all"]);
    expect(found("x.css", ".a { transition-property: color, border-radius; }")).toEqual([
      "1:transition-property: border-radius",
    ]);
    // A size transitions only in the layout-motion home, and only the sizes that rule names.
    const layout =
      ".a { transition-property: width, grid-template-rows; }\n.b { transition: height var(--ui-dur-layout); }";
    expect(found("theme.css", layout, { ...POLICY, layoutMotion: [] })).toEqual([
      "1:transition-property: width, grid-template-rows",
      "1:transition: height",
    ]);
    expect(found("theme.css", layout)).toEqual([]);
    const projections =
      '[data-layout-motion="shared-bounds"] { transition-property: clip-path; }\n[data-layout-motion="shared-artwork"] { transition-property: transform; }';
    expect(found("theme.css", projections)).toEqual([]);
    expect(found("x.css", projections)).toEqual([
      "1:transition-property: clip-path",
      "1:transition-property: transform",
    ]);
    expect(found("theme.css", ".other { transition-property: clip-path, transform; }")).toEqual([
      "1:transition-property: clip-path, transform",
    ]);
    expect(found("theme.css", ".a { transition-property: width, border-radius; }")).toEqual([
      "1:transition-property: border-radius",
    ]);
    // The app window's fold is one registered value in a layout-motion home, with the visibility of
    // what is gone at one end and a header's cut; elsewhere it is refused, and so is visibility on
    // its own.
    const fold = ".a { transition-property: --fold, visibility; }";
    expect(found("theme.css", fold)).toEqual([]);
    expect(found("x.css", fold)).toEqual(["1:transition-property: --fold, visibility"]);
    // A panel's header is cut before the window's switches while the panel slides.
    const header = ".ui-shell .pk-dock .pk-dock-header { transition-property: clip-path; }";
    expect(found("theme.css", header)).toEqual([]);
    expect(found("x.css", header)).toEqual(["1:transition-property: clip-path"]);
    expect(found("theme.css", ".a { transition-property: --switches-share; }")).toEqual([]);
    expect(found("theme.css", ".a { transition-property: --fold, --other; }")).toEqual([
      "1:transition-property: --other",
    ]);
    expect(found("theme.css", ".a { transition-property: clip-path; }")).toEqual([
      "1:transition-property: clip-path",
    ]);
    expect(found("x.css", ".a { transition-property: --switches-share; }")).toEqual([
      "1:transition-property: --switches-share",
    ]);
    expect(found("theme.css", ".a { transition-property: visibility; }")).toEqual([
      "1:transition-property: visibility",
    ]);
    // The stream's veil eases its registered strength away; the same property on another hook,
    // another custom property on the stream, or a gradient transition there is refused.
    const veil = "--_stream-veil var(--ui-dur-reveal) var(--ui-ease-out)";
    expect(found("t.css", `:root .ui-stream { transition: ${veil}; }`)).toEqual([]);
    expect(
      found(
        "t.css",
        `:root .ui-frame { transition: ${veil}; }\n` +
          ":root .ui-stream { transition: --ui-other 150ms, background-image 150ms; }",
      ),
    ).toEqual(["1:transition: --_stream-veil", "1:transition: --ui-other, background-image"]);
  });

  it("rule 2 — hover and press transforms", () => {
    expect(
      tsx('<i className="hover:scale-110 active:scale-95 group-hover:-translate-y-0.5" />'),
    ).toEqual(["2:hover:scale-110", "2:active:scale-95", "2:group-hover:-translate-y-0.5"]);
    expect(tsx('<i className="scale-110 rotate-180" />')).toEqual([]);
    expect(found("x.css", ".a:hover { transform: scale(1.05); }")).toEqual([
      "2:.a:hover { transform: scale(1.05) }",
    ]);
  });

  it("rule 3 — durations", () => {
    expect(
      tsx('<i className="duration-150 duration-200 duration-[var(--ui-dur-fast)]" />'),
    ).toEqual([]);
    expect(tsx('<i className="duration-100 duration-300 duration-[250ms]" />')).toEqual([
      "3:duration-100",
      "3:duration-300",
      "3:duration-[250ms]",
    ]);
    const entrance = { ...POLICY, entranceMotion: ["screens/probe.tsx"] };
    expect(
      found(
        "screens/probe.tsx",
        'export const P = () => <i className="duration-300" />;',
        entrance,
      ),
    ).toEqual([]);
    expect(
      found("x.css", ".a { transition: color 160ms; }\n.b { transition-duration: 90ms; }"),
    ).toEqual(["3:transition-duration: 90ms"]);
  });

  it("rule 4 — nested radius", () => {
    expect(tsx('<div className="rounded-lg p-3"><div className="rounded-md" /></div>')).toEqual([
      "4:<div> rounded-md in a padded rounded box",
    ]);
    expect(
      tsx(
        '<div className="rounded-lg p-3"><div className="rounded-[var(--radius-inner)]" /><span className="rounded-full" /></div>',
      ),
    ).toEqual([]);
    expect(tsx('<div className="rounded-lg px-3"><div className="rounded-md" /></div>')).toEqual(
      [],
    );
  });

  it("rule 5 — a clipping rounded box owns the border", () => {
    expect(
      tsx(
        '<div className="overflow-hidden rounded-md"><ul className="border border-line" /></div>',
      ),
    ).toEqual(["5:<ul> border inside a clipping rounded box"]);
    expect(
      tsx('<div className="overflow-hidden rounded-md border"><ul className="border-t" /></div>'),
    ).toEqual([]);
  });

  it("rule 6 — halos and pulses", () => {
    expect(tsx('<i className="animate-ping" />')).toEqual(["6:animate-ping"]);
    expect(tsx('<i className="animate-pulse" />')).toEqual(["6:animate-pulse"]);
    expect(tsx('<i className="ui-live animate-pulse" data-live="caret" />')).toEqual([]);
    expect(
      found(
        "components/icons/dot/dot.tsx",
        'export const S = () => <i className="animate-pulse" />;',
      ),
    ).toEqual([]);
    expect(
      tsx('<i className="h-2 w-2 rounded-full bg-tone-success-fg ring-2 ring-tone-success-bg" />'),
    ).toEqual(["6:ring-tone-success-bg on a dot"]);
    expect(tsx('<i className="size-2 rounded-full ring-2 ring-canvas" />')).toEqual([]);
  });

  it("rule 7 — an icon in a tint of itself", () => {
    expect(
      tsx(
        '<span className="bg-tone-danger-bg text-tone-danger-fg"><span className="h-2.5 w-2.5 bg-current" /></span>',
      ),
    ).toEqual(["7:<span> holds only an icon, in danger ink on danger tint"]);
    expect(
      tsx('<span className="bg-red-50 text-red-600"><GlyphIcon d={x} /></span>', PALETTE_OK),
    ).toEqual(["7:<span> holds only an icon, in red ink on red tint"]);
    expect(
      tsx(
        '<span className="bg-tone-danger-bg text-tone-danger-fg"><GlyphIcon d={x} />{label}</span>',
      ),
    ).toEqual([]);
    expect(
      tsx(
        '<span className="bg-tone-danger-emphasis text-tone-danger-emphasis-fg"><GlyphIcon d={x} /></span>',
      ),
    ).toEqual([]);
  });

  it("rule 8 — coloured left-border callouts", () => {
    expect(tsx('<div className="border-l-4 border-tone-attention-line" />')).toEqual([
      "8:border-l-4 in a colour",
    ]);
    // Any width, the brand scale included, and the stylesheet spelling.
    expect(
      tsx(
        '<><div className="border-l border-brand-500" /><i className="border-s-[3px] border-accent" /></>',
      ),
    ).toEqual(["8:border-l in a colour", "8:border-s-[3px] in a colour"]);
    expect(
      found(
        "x.css",
        ".a { border-left: 2px solid var(--site-brand-600); }\n.b { border-left: 1px solid var(--site-gray-200); }",
      ),
    ).toEqual(["8:.a { border-left: 2px solid var(--site-brand-600) }"]);
    expect(found("x.css", ".q { @apply border-l-2 border-amber-400; }", PALETTE_OK)).toEqual([
      "8:border-l-2 in a colour",
    ]);
    expect(tsx('<div className="border-l-2 border-line" />')).toEqual([]);
  });

  it("rule 9 — tint and line of one hue", () => {
    expect(
      tsx('<div className="border-t border-tone-attention-line bg-tone-attention-bg" />'),
    ).toEqual(["9:attention: tint and line on one box"]);
    expect(
      found(
        "toast.ts",
        'export const K = { error: "border-red-200 bg-red-50 text-red-800" };',
        PALETTE_OK,
      ),
    ).toEqual(["9:red: tint and line on one box"]);
    expect(
      tsx('<div className="border border-line bg-tone-attention-bg text-tone-attention-fg" />'),
    ).toEqual([]);
    expect(tsx('<span className="border border-tone-danger-line text-tone-danger-fg" />')).toEqual(
      [],
    );
  });

  it("rule 10 — mood badges", () => {
    expect(tsx("<Badge>New</Badge>")).toEqual(["10:<Badge>New</Badge>"]);
    expect(tsx("<Badge>✨</Badge>")).toEqual(["10:<Badge>✨</Badge>"]);
    expect(
      found("beta.tsx", "export function BetaBadge() { return <Badge>beta</Badge>; }"),
    ).toEqual([]);
    expect(tsx("<Badge>Running</Badge>")).toEqual([]);
  });

  it("rule 11 — one spinner", () => {
    expect(
      tsx('<i className="animate-spin rounded-full border-2 border-t-transparent" />'),
    ).toEqual(["11:animate-spin", "11:border-t-transparent"]);
    expect(
      found(
        "components/icons/spinner/spinner.tsx",
        'export const S = () => <svg className="animate-spin" />;',
      ),
    ).toEqual([]);
  });

  it("rule 12 — rhythm steps", () => {
    expect(tsx('<div className="gap-0.5 gap-x-5 space-y-2.5 p-[3px]" />')).toEqual([
      "12:gap-0.5",
      "12:gap-x-5",
      "12:space-y-2.5",
      "12:p-[3px]",
    ]);
    expect(
      tsx(
        '<div className="gap-1 gap-1.5 space-y-3 p-4 px-2.5 gap-[var(--ui-stack-1)] -space-x-2" />',
      ),
    ).toEqual([]);
  });

  it("rule 13 — text rungs", () => {
    expect(tsx('<i className="text-[11px] text-[0.6875rem]" />')).toEqual([
      "13:text-[11px]",
      "13:text-[0.6875rem]",
      "23:text-[11px]",
      "23:text-[0.6875rem]",
    ]);
    expect(tsx('<i className="text-xs text-[0.85em] text-[var(--ui-text-code-size)]" />')).toEqual(
      [],
    );
  });

  it("rule 14 — uppercase and eyebrows", () => {
    expect(tsx('<i className="uppercase tracking-wide" />')).toEqual([
      "14:uppercase",
      "14:tracking-wide",
    ]);
    expect(tsx('<i className="tracking-[0.08em] tracking-[-0.02em] tracking-tight" />')).toEqual([
      "14:tracking-[0.08em]",
    ]);
    // A public-site rule does not borrow the app's hook to letter-space or uppercase a label.
    expect(
      found(
        "s.css",
        ".site-eyebrow.ui-eyebrow { text-transform: uppercase; letter-spacing: 0.025em; }\n" +
          ".ui-eyebrow { letter-spacing: 0.04em; }\n.title { letter-spacing: -0.025em; }",
      ),
    ).toEqual([
      "14:.site-eyebrow.ui-eyebrow { text-transform: uppercase }",
      "14:.site-eyebrow.ui-eyebrow { letter-spacing: 0.025em }",
    ]);
    expect(tsx('<div><p className="ui-eyebrow">Group</p><h2>Title</h2></div>')).toEqual([
      "14:eyebrow directly above <h2>",
    ]);
    expect(tsx('<><Text variant="eyebrow">Group</Text><Heading level={3}>T</Heading></>')).toEqual([
      "14:eyebrow directly above <Heading>",
    ]);
    expect(tsx('<div><p className="ui-eyebrow">Group</p><ul /></div>')).toEqual([]);
    expect(
      found(
        "t.css",
        ".a .ui-eyebrow { text-transform: uppercase; }\n.b { text-transform: uppercase; }\n" +
          // The transcript's mono capitals: a step's label is a group-label rung in Console;
          // a plot's axis labels are the same rung.
          '.ui-activity [data-slot="label"] { text-transform: uppercase; }\n' +
          '.ui-chart [data-part="label"] { text-transform: uppercase; }',
      ),
    ).toEqual(["14:.b { text-transform: uppercase }"]);
  });

  it("rules 15, 16, 22 — the named components", () => {
    expect(
      found("chip.tsx", 'export function StatChip() { return <span className="font-mono" />; }'),
    ).toEqual(["15:StatChip has no tabular-nums"]);
    expect(
      found("button.tsx", 'export function Button() { return <button className="font-mono" />; }'),
    ).toEqual(["16:font-mono in Button"]);
    expect(
      found("t.css", ".x .ui-frame > [data-slot=head] { font-family: var(--ui-font-mono); }"),
    ).toEqual(["16:.x .ui-frame > [data-slot=head] { font-family: var(--ui-font-mono) }"]);
    // The technical marks may take the mono face; the text beside them may not.
    expect(
      found(
        "t.css",
        ".x .ui-notice::before { font-family: var(--ui-font-mono); }\n" +
          '.x .ui-activity [data-slot="label"] { font-family: var(--ui-font-mono); }\n' +
          '.x .ui-activity [data-slot="detail"] { font-family: var(--ui-font-mono); }',
      ),
    ).toEqual(['16:.x .ui-activity [data-slot="detail"] { font-family: var(--ui-font-mono) }']);
    expect(
      found(
        "page-header.tsx",
        "export function PageHeader({ title, eyebrow }: { title: string; eyebrow?: string }) { return <h2>{title}</h2>; }",
      ),
    ).toEqual(["22:PageHeader takes an eyebrow"]);
  });

  it("rule 17 — one surface per region", () => {
    expect(
      tsx(
        '<div className="border bg-surface">{items.map((i) => <div className="rounded-md border bg-surface-muted" />)}</div>',
      ),
    ).toEqual(["17:<div> surface inside the surface at line 1"]);
    expect(
      tsx('<div className="border bg-surface"><span className="border bg-surface" /></div>'),
    ).toEqual([]);
  });

  it("rule 18 — decoration", () => {
    expect(
      tsx(
        '<i className="bg-gradient-to-r bg-[radial-gradient(circle,red,blue)] backdrop-blur-md" />',
      ),
    ).toEqual([
      "18:bg-gradient-to-r",
      "18:bg-[radial-gradient(circle,red,blue)]",
      "18:backdrop-blur-md",
    ]);
    // Neither a floating layer nor the page behind a dialog is an exception.
    expect(tsx('<i className="ui-glass backdrop-blur-md" />')).toEqual(["18:backdrop-blur-md"]);
    expect(tsx('<i className="ui-scrim backdrop-blur-md" />')).toEqual(["18:backdrop-blur-md"]);
    expect(
      found(
        "t.css",
        ".ui-wash { background-image: radial-gradient(red, blue); }\n.hatch { background-image: repeating-linear-gradient(red, blue); }",
      ),
    ).toEqual(["18:.ui-wash { background-image: …gradient() }"]);
    // The running activity row's highlight may paint a gradient (it says a step is in progress);
    // a resting activity row may not.
    expect(
      found(
        "t.css",
        ':root .ui-activity[data-state="running"] [data-slot="label"] { background-image: linear-gradient(red, blue); }\n' +
          ':root .ui-activity[data-state="done"] { background: linear-gradient(red, blue); }',
      ),
    ).toEqual(['18::root .ui-activity[data-state="done"] { background: …gradient() }']);
    // A streaming reply's veil may mask with one too (its newest lines fade in through it), and
    // so may the host while the veil eases away (`data-settling`); the finished reply, or the
    // stream's rules outside those states, may not.
    expect(
      found(
        "t.css",
        ':root .ui-stream[data-state="streaming"]:has(> [data-slot="caret"]:last-child) { mask-image: linear-gradient(#000, transparent); }\n' +
          ":root .ui-stream[data-settling] { -webkit-mask-image: linear-gradient(#000, transparent); }\n" +
          ":root .ui-stream { mask-image: linear-gradient(red, blue); }\n" +
          ':root .ui-stream[data-state="done"]::after { background-image: linear-gradient(red, blue); }',
      ),
    ).toEqual([
      "18::root .ui-stream { mask-image: …gradient() }",
      '18::root .ui-stream[data-state="done"]::after { background-image: …gradient() }',
    ]);
    // A chart may paint a gradient as a mask (an area's fade, a bar's hatch); a mask gradient on
    // any other hook is the tell like a background one.
    expect(
      found(
        "t.css",
        ':root .ui-chart [data-part="area"] { mask-image: linear-gradient(#000, transparent); }\n' +
          ':root .ui-chart [data-part="bar"] { -webkit-mask-image: repeating-linear-gradient(red, blue); }\n' +
          ":root .ui-frame { mask-image: linear-gradient(red, blue); }",
      ),
    ).toEqual(["18::root .ui-frame { mask-image: …gradient() }"]);
    // The app window's field is one flat colour: a wash on the shell is decoration, flagged as on
    // any other hook, and a blur on its navigation column is off as well.
    expect(
      found(
        "t.css",
        ':root .ui-shell { background-image: radial-gradient(red, blue); }\n:root .ui-shell > [data-slot="nav"] { backdrop-filter: blur(4px); }\n:root .ui-frame { background: linear-gradient(red, blue); }',
      ),
    ).toEqual([
      "18::root .ui-shell { background-image: …gradient() }",
      '18::root .ui-shell > [data-slot="nav"] { backdrop-filter: blur(4px) }',
      "18::root .ui-frame { background: …gradient() }",
    ]);
    // Nothing blurs what is behind it, but for the public sites' header.
    expect(
      found(
        "t.css",
        ":root .ui-scrim { backdrop-filter: blur(14px); }\n:root .ui-glass { -webkit-backdrop-filter: blur(16px); }\n.site-ui-header.ui-glass { backdrop-filter: blur(8px); }\n.site-ui-menu-panel { backdrop-filter: none; }",
      ),
    ).toEqual([
      "18::root .ui-scrim { backdrop-filter: blur(14px) }",
      "18::root .ui-glass { -webkit-backdrop-filter: blur(16px) }",
    ]);
  });

  it("rule 19 — shadows", () => {
    expect(
      tsx(
        '<i className="shadow-md shadow-2xl shadow-black/10 drop-shadow-sm shadow" />',
        PALETTE_OK,
      ),
    ).toEqual([
      "19:shadow-md",
      "19:shadow-2xl",
      "19:shadow-black/10",
      "19:drop-shadow-sm",
      "19:shadow",
    ]);
    expect(
      tsx(
        '<i className="shadow-sm shadow-lg shadow-xl shadow-none shadow-[var(--ui-shadow-drawer)]" />',
      ),
    ).toEqual([]);
  });

  it("rule 20 — colour is tokens", () => {
    expect(
      tsx('<i className="bg-gray-100 dark:bg-surface text-white" style={{ color: "#2563eb" }} />'),
    ).toEqual(["20:bg-gray-100", "20:dark:bg-surface", "20:text-white", "20:#2563eb"]);
    expect(found("avatar.ts", 'export const C = "#2563eb";')).toEqual([]);
    expect(found("screens/p.tsx", 'export const L = "trace file #001";')).toEqual([]);
    expect(
      found("x.tsx", 'export const X = () => <i className="bg-gray-100" />;', PALETTE_OK),
    ).toEqual([]);
  });

  it("hold an allowlist to its exact counts, so it only shrinks", () => {
    const hit = (rel: string, line: number) => ({
      rule: 13 as const,
      file: `packages/web/src/${rel}`,
      line,
      found: "text-[11px]",
    });
    const hits = [hit("a.tsx", 1), hit("a.tsx", 2), hit("b.tsx", 3), hit("c.tsx", 4)];
    const problems = allowlistProblems(
      hits,
      13,
      {
        "a.tsx": { 13: [1, "W4"] }, // two hits against one allowed: the second is new slop
        "c.tsx": { 13: [2, "W6"] }, // one left of two: the entry shrinks
        "d.tsx": { 13: [1, "W7"] }, // none left: the entry goes
        "e.tsx": { 12: [1, "W7"] }, // another rule's entry is not this rule's business
      },
      (h) => h.file.slice("packages/web/src/".length),
    );
    expect(problems).toEqual([
      "a.tsx: 2 where 1 are allowlisted (W4)\n    packages/web/src/a.tsx:1  text-[11px]\n    packages/web/src/a.tsx:2  text-[11px]",
      "b.tsx: 1 new\n    packages/web/src/b.tsx:3  text-[11px]",
      'c.tsx: 1 left of 2 — shrink the entry to [1, "W6"]',
      "d.tsx: none left of 1 (W7) — delete the entry",
    ]);
  });

  it("rule 23 — no text below 12px", () => {
    expect(tsx('<i className="text-[11px] text-[0.625rem] text-[12px]" />', PALETTE_OK)).toEqual([
      "13:text-[11px]",
      "13:text-[0.625rem]",
      "13:text-[12px]",
      "23:text-[11px]",
      "23:text-[0.625rem]",
    ]);
    expect(tsx("<svg><text fontSize={9} /><text fontSize={12} /></svg>")).toEqual([
      "23:<text fontSize=9>",
    ]);
    expect(
      found(
        "x.css",
        ".a { font-size: 11px; }\n.b { font-size: 0.75rem; }\n.c { font-size: 0.8em; }",
      ),
    ).toEqual(["23:.a { font-size: 11px }"]);
  });

  it("rule 24 — no middle dot between items", () => {
    expect(
      found(
        "strings.ts",
        'export const S = { os: "Linux · Windows · macOS", name: "Zhang·San", c: "© 2026, Apache-2.0" };',
      ),
    ).toEqual(["24:Linux · Windows · macOS"]);
    expect(tsx('<p>{date}{" · "}{kind}</p>')).toEqual(["24:<p> holds a lone middle dot"]);
    expect(tsx("<p><span>{date}</span><span>{kind}</span></p>")).toEqual([]);
  });

  it("rule 21 — emoji in copy", () => {
    expect(found("strings.ts", 'export const T = { title: "✨ New" };')).toEqual(["21:✨"]);
    expect(found("strings-en.ts", 'export const S = { ok: "Done ✓", copy: "© 2026" };')).toEqual(
      [],
    );
  });
});
