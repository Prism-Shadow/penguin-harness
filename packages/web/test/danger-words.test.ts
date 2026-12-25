/**
 * The words of what deletes something, against the red wash painted under them.
 *
 * - Given the kit's own colours or any built-in theme, light or dark, when a destructive button is at
 *   rest or under the pointer, a destructive menu entry is highlighted, or a destructive badge
 *   stands, then its words keep 4.5:1 on every surface it stands on. So does the sign of the
 *   Windows close button on its full red, pressed too. Every other one looks pressed as it does
 *   under the pointer.
 *
 * The strengths are read from the kit's style sheet, the colours from its tokens and the packs.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  analyzePack,
  composite,
  contrastRatio,
  parseColor,
  resolveThemeValue,
  type Rgba,
} from "../../theme-pack/src/testing";
import { INITIAL_THEME_ID, THEME_IDS } from "../../kit/src/themes/tokens";

type Mode = "light" | "dark";
const styles = (name: string) =>
  readFileSync(new URL(`../../kit/src/styles/${name}`, import.meta.url), "utf8");
const SHEET = styles("style-penguin.css");
const TOKENS = styles("tokens.css");

/** What a rule applies: `dark:hover:bg-destructive/30` and the like. */
function utilities(selector: string) {
  const body = new RegExp(`\\n  \\${selector} \\{([\\s\\S]*?)\\n  \\}`).exec(SHEET)?.[1];
  const applied = /@apply ([^;]+);/.exec(body ?? "")?.[1];
  if (applied === undefined) throw new Error(`no rule for ${selector}`);
  return applied.split(/\s+/);
}

const WASH = /^bg-destructive\/(\d+)$/;
const WORDS = /^text-(destructive(?:-ink|-label|-label-hover)?)$/;

/** A variable as the kit's own sheet sets it in a mode; dark takes the light one where it has none. */
function own(name: string, mode: Mode): string | undefined {
  const [light, dark] = [":root", ".dark"].map((selector) =>
    TOKENS.split(`\n${selector} {`)
      .slice(1)
      .map((rest) => new RegExp(`\\n  ${name}: ([^;]+);`).exec(rest.split("\n}")[0]!)?.[1])
      .find((value) => value !== undefined),
  );
  return mode === "dark" && dark !== undefined ? dark : light;
}

/** How much of a colour of the words is the red: `--color-destructive-ink: color-mix(… 70%, …)`. */
function redOf(name: string, mode: Mode): number {
  if (name === "destructive") return 1;
  const mix = `--color-${name}: color-mix(in oklab, var(--destructive) `;
  const share = TOKENS.split(mix)[1]?.split(",")[0];
  const value = share?.startsWith("var(") ? own(share.slice(4, -1), mode) : share;
  if (value === undefined || !value.endsWith("%")) throw new Error(`no share of red in ${name}`);
  return parseFloat(value) / 100;
}

/** How strong the wash is and how much of the words' colour is the red, in one state and mode. */
function drawn(selector: string, state: string, mode: Mode) {
  // The last that applies wins: a state's over the one at rest, dark's own over both.
  const variants = ["", state, ...(mode === "dark" ? ["dark:", `dark:${state}`] : [])];
  const pick = (utility: RegExp): string => {
    const found = variants.flatMap((variant) =>
      utilities(selector).flatMap((name) => {
        const match = name.startsWith(variant) ? utility.exec(name.slice(variant.length)) : null;
        return match === null ? [] : [match[1]!];
      }),
    );
    if (found.length === 0) throw new Error(`${selector} ${state}: no ${utility}`);
    return found.at(-1)!;
  };
  return { wash: Number(pick(WASH)) / 100, red: redOf(pick(WORDS), mode) };
}

// CSS mixes these in oklab: https://bottosson.github.io/posts/oklab/
const linear = (v: number) => (v <= 10.31475 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const encoded = (v: number) =>
  255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
function oklab({ r, g, b }: Rgba): [number, number, number] {
  const [R, G, B] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function mixed(one: Rgba, other: Rgba, share: number): Rgba {
  const [p, q] = [oklab(one), oklab(other)];
  const [L, a, b] = [0, 1, 2].map((i) => p[i]! * share + q[i]! * (1 - share));
  const l = (L! + 0.3963377774 * a! + 0.2158037573 * b!) ** 3;
  const m = (L! - 0.1055613458 * a! - 0.0638541728 * b!) ** 3;
  const s = (L! - 0.0894841775 * a! - 1.291485548 * b!) ** 3;
  return {
    r: encoded(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: encoded(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: encoded(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    a: 1,
  };
}

/** The red, the ink and the surfaces under a pack, or the kit's own without one. */
function colours(pack: string, mode: Mode) {
  const read = (kit: string, ui: string) => {
    const value =
      pack === "kit"
        ? own(kit, mode)
        : resolveThemeValue(ui, mode, analyzePack(pack), analyzePack(INITIAL_THEME_ID));
    const color = parseColor(value ?? "");
    if (color === null) throw new Error(`${pack} ${mode}: can't read ${kit}, ${value}`);
    return color;
  };
  const page = read("--background", "--ui-shell-main-bg");
  const ink = read("--foreground", "--ui-fg");
  const dialog = composite(read("--popover", "--ui-overlay"), page);
  // In dark a list lies one step of 5% ink over the dialog, and a list opened from it one more.
  const above = (ground: Rgba) => (mode === "dark" ? mixed(ground, ink, 0.95) : ground);
  const list = above(dialog);
  return {
    red: read("--destructive", "--ui-tone-danger-fg"),
    ink,
    sign: read("--destructive-foreground", "--ui-canvas"),
    button: {
      page,
      card: composite(read("--card", "--ui-surface"), page),
      dialog,
      "muted fill": composite(read("--muted", "--ui-surface-muted"), page),
      popover: list,
    },
    entry: { menu: list, submenu: above(list) },
  };
}

const BUTTON = ".pk-button-variant-destructive";
const CASES = [
  { what: "button at rest", on: "button", selector: BUTTON, state: "" },
  { what: "button under the pointer", on: "button", selector: BUTTON, state: "hover:" },
  { what: "badge", on: "button", selector: ".pk-badge-variant-destructive", state: "" },
  ...["dropdown-menu", "context-menu", "menubar"].map((menu) => ({
    what: `highlighted entry of a ${menu}`,
    on: "entry",
    selector: `.pk-${menu}-item`,
    state: "data-[variant=destructive]:focus:",
  })),
] as const;

it("the icon of a menu entry that deletes has the colour of its words, highlighted too", () => {
  for (const { on, selector } of CASES)
    if (on === "entry")
      expect(utilities(selector).join(" "), selector).toContain(
        "data-[variant=destructive]:*:[svg]:text-current",
      );
});

describe.each(["kit", ...THEME_IDS])("%s", (pack) => {
  it.each(["light", "dark"] as const)("%s: what deletes can be read", (mode) => {
    const look = colours(pack, mode);
    const faint = CASES.flatMap(({ what, on, selector, state }) => {
      const { wash, red } = drawn(selector, state, mode);
      const words = mixed(look.red, look.ink, red);
      return Object.entries(look[on as "button" | "entry"]).flatMap(([surface, ground]) => {
        const ratio = contrastRatio(words, composite({ ...look.red, a: wash }, ground));
        return ratio < 4.5 ? [`${what} on a ${surface}: ${ratio.toFixed(2)}:1`] : [];
      });
    });
    const pressed = /active:bg-destructive\/(\d+)/.exec(SHEET)![1]!;
    for (const [surface, ground] of Object.entries(look.button)) {
      const fill = composite({ ...look.red, a: Number(pressed) / 100 }, ground);
      const ratio = contrastRatio(look.sign, fill);
      if (ratio < 4.5) faint.push(`pressed close button on a ${surface}: ${ratio.toFixed(2)}:1`);
    }
    expect(faint, faint.join("\n")).toEqual([]);
  });
});
