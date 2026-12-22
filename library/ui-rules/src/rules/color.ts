/** Colours come from the theme, so the look follows the person's theme, mode and accent. */
import { dropFallbacks } from "../read/css.js";
import { ancestors, type Element } from "../read/markup.js";
import type { ClassToken } from "../read/classes.js";
import { componentAt, type Source } from "../read/source.js";
import type { Hit, Rule, ScanContext, Surface } from "../types.js";
import { colorsIn, type Color } from "./values.js";

/** Every `--wb-*` variable `/workbench-ui.css` sets; a test holds the list to that file. */
export const WB_VARIABLES: ReadonlySet<string> = new Set(
  [
    ...[
      "bg",
      "canvas",
      "surface",
      "fg",
      "muted",
      "border",
      "hover",
      "accent",
      "accent-fg",
      "radius",
      "font",
      "mono",
    ],
    ...["success", "attention", "danger", "done", "neutral", "info"].flatMap((tone) =>
      ["fg", "bg", "line"].map((part) => `tone-${tone}-${part}`),
    ),
  ].map((name) => `--wb-${name}`),
);

/** Whether something sets this custom property on a page of this surface. */
function isSet(name: string, { surface, declared }: ScanContext): boolean {
  if (surface === "product" || declared.has(name)) return true;
  return name.startsWith("--ui-") || (surface === "app-plain" && WB_VARIABLES.has(name));
}

const COLOURED =
  /^--|color$|^background(-image)?$|^border(-(top|right|bottom|left|block|inline)(-(start|end))?)?$|^outline$|^column-rule$|^text-decoration$|^fill$|^stroke$|shadow$|filter$|^font$/;

type Part =
  | "text"
  | "quiet"
  | "fill"
  | "page"
  | "line"
  | "accent"
  | "danger"
  | "success"
  | "attention"
  | "info"
  | "chart"
  | "shadow"
  | "scrim";

const NAMES: Record<Exclude<Surface, "standalone">, Record<Part, string>> = {
  "app-plain": {
    text: "var(--wb-fg)",
    quiet: "var(--wb-muted)",
    fill: "var(--wb-surface)",
    page: "var(--wb-canvas)",
    line: "var(--wb-border)",
    accent: "var(--wb-accent)",
    danger: "var(--wb-tone-danger-fg)",
    success: "var(--wb-tone-success-fg)",
    attention: "var(--wb-tone-attention-fg)",
    info: "var(--wb-tone-info-fg)",
    chart: "var(--ui-chart-1)",
    shadow: "var(--ui-shadow-overlay)",
    scrim: "var(--ui-overlay-backdrop)",
  },
  "app-tsx": {
    text: "var(--ui-fg)",
    quiet: "var(--ui-fg-muted)",
    fill: "var(--ui-surface)",
    page: "var(--ui-canvas)",
    line: "var(--ui-line)",
    accent: "var(--ui-accent)",
    danger: "var(--ui-tone-danger-fg)",
    success: "var(--ui-tone-success-fg)",
    attention: "var(--ui-tone-attention-fg)",
    info: "var(--ui-tone-info-fg)",
    chart: "var(--ui-chart-1)",
    shadow: "var(--ui-shadow-overlay)",
    scrim: "var(--ui-overlay-backdrop)",
  },
  product: {
    text: "var(--foreground)",
    quiet: "var(--muted-foreground)",
    fill: "var(--muted)",
    page: "var(--background)",
    line: "var(--border)",
    accent: "var(--primary)",
    danger: "var(--destructive)",
    success: "var(--success)",
    attention: "var(--warning)",
    info: "var(--info)",
    chart: "var(--chart-1)",
    shadow: "var(--shadow-8)",
    scrim: "var(--overlay)",
  },
};

/** The hue of a hex or `rgb()` colour in degrees, or null. */
function hue(color: Color): number | null {
  if (color.grey) return null;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(color.text)?.[1];
  const parts =
    hex === undefined
      ? /^rgba?\(/i.test(color.text)
        ? (color.text.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
        : null
      : (hex.length > 4 ? hex.match(/../g)! : [...hex].map((c) => c + c))
          .slice(0, 3)
          .map((p) => parseInt(p, 16));
  if (parts === null || parts.length < 3) return null;
  const [r, g, b] = parts as [number, number, number];
  const max = Math.max(r, g, b);
  const span = max - Math.min(r, g, b);
  // A hint of colour is a tinted grey, not a meaning.
  if (span < 40) return null;
  const raw =
    max === r ? ((g - b) / span) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return (raw * 60 + 360) % 360;
}

function partOf(property: string, color: Color, selector: string, surface: Surface): Part {
  if (/shadow|filter/.test(property)) return "shadow";
  if (/::backdrop/.test(selector)) return "scrim";
  const h = hue(color);
  if (h !== null && !property.startsWith("--")) {
    if (h < 20 || h >= 340) return "danger";
    if (h < 65) return "attention";
    if (h < 170) return "success";
    if (h < 230) return "info";
    return "accent";
  }
  if (property.startsWith("--")) {
    if (/danger|error|red/.test(property)) return "danger";
    if (/success|ok|green/.test(property)) return "success";
    if (/warn|amber|orange|yellow/.test(property)) return "attention";
    if (/muted|subtle|secondary|dim|quiet/.test(property)) return "quiet";
    if (/line|border|rule|divider/.test(property)) return "line";
    if (/ink|text|fg|foreground/.test(property)) return "text";
    if (/panel|surface|card|soft|stage|hover/.test(property)) return "fill";
    if (/bg|background|canvas|page/.test(property)) return "page";
    return "accent";
  }
  if (/^(border|outline|column-rule|stroke)/.test(property)) return "line";
  if (/^background/.test(property))
    return surface === "product" && /^(#fff(fff)?|white)$/i.test(color.text) ? "page" : "fill";
  return "text";
}

/** A picture of its own: a mark or an illustration drawn in several colours. */
function isPicture(element: Element | null): boolean {
  if (element === null) return false;
  const svg = [element, ...ancestors(element)].find((e) => e.tag === "svg");
  if (svg === undefined) return false;
  const colors = new Set<string>();
  const walk = (e: Element) => {
    for (const a of e.attributes)
      if (/^(fill|stroke|stop-?color)$/i.test(a.name) && typeof a.value === "string")
        for (const c of colorsIn(a.value)) if (!c.grey) colors.add(c.text.toLowerCase());
    for (const child of e.children) if (child.kind === "element") walk(child.element);
  };
  walk(svg);
  return colors.size >= 3;
}

const PALETTE =
  /^(bg|text|border|ring|fill|stroke|from|to|via|outline|divide|placeholder|decoration|shadow|accent|caret)(?:-[xytrbles]{1,2})?-(?:(gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(\d{2,3})|(?=(?:white|black)\b)(white|black))(\/.+)?$/;
const GREY = /^(gray|slate|zinc|neutral|stone|black|white)$/;
const MEANING: readonly (readonly [RegExp, Part, string])[] = [
  [/^(red|rose)$/, "danger", "destructive"],
  [/^(orange|amber|yellow)$/, "attention", "warning"],
  [/^(lime|green|emerald|teal)$/, "success", "success"],
  [/^(cyan|sky|blue)$/, "info", "info"],
];

/** The class with the states it had: `hover:` stays, `dark:` goes, because a token switches by itself. */
const inState = (c: ClassToken, utility: string) =>
  [...c.variants.filter((v) => v !== "dark"), utility].join(":");

/** What to write for a palette class: the grey's job by its depth, the hue's meaning otherwise. */
function semantic(
  c: ClassToken,
  family: string,
  name: string,
  shade: number,
  opacity: string,
  surface: "product" | "app-tsx" | "app-plain",
): string {
  const meaning = MEANING.find(([hues]) => hues.test(name));
  const line = /^(border|divide|ring|outline)$/.test(family);
  if (surface !== "product")
    return NAMES[surface][meaning?.[1] ?? (line ? "line" : family === "bg" ? "fill" : "text")];
  if (meaning !== undefined)
    return family === "bg" && (shade <= 200 || shade >= 900)
      ? `bg-${meaning[2]}/10`
      : `${family}-${meaning[2]}${opacity}`;
  if (!GREY.test(name))
    return family === "bg" ? `bg-primary${opacity}` : line ? "border-ring" : `${family}-primary`;
  if (line)
    return family === "ring" || family === "outline" ? `${family}-ring` : `${family}-border`;
  if (family === "bg") {
    if (name === "white" || shade === 950) return "bg-background";
    // Between the two ends a grey is a mark, such as a dot, not a surface.
    return shade >= 300 &&
      shade <= 600 &&
      !/^\/[12]?\d$/.test(opacity) &&
      c.variants.every((v) => v === "dark")
      ? "bg-muted-foreground"
      : "bg-muted";
  }
  const strong = c.variants.includes("dark")
    ? shade <= 300 || name === "white"
    : shade >= 700 || name === "black";
  return `${family}-${strong ? "foreground" : "muted-foreground"}`;
}

function* inClasses(source: Source, { surface }: ScanContext): Iterable<Hit> {
  if (surface === "standalone") return;
  for (const { classes, element } of source.classes)
    for (const c of classes) {
      const palette = PALETTE.exec(c.utility);
      // A frame's white is the paper of the document inside it, as a browser tab draws it.
      if (element?.tag === "iframe" && c.utility === "bg-white") continue;
      if (palette !== null) {
        const write = semantic(
          c,
          palette[1]!,
          palette[2] ?? palette[4]!,
          Number(palette[3] ?? 0),
          palette[5] ?? "",
          surface,
        );
        yield {
          at: c.at,
          found: c.token,
          write: surface === "product" ? inState(c, write) : write,
        };
      } else if (c.variants.includes("dark") && surface === "product")
        yield {
          at: c.at,
          found: c.token,
          write: "no `dark:` class; the kit’s tokens switch by themselves",
        };
      else {
        const value = /\[([^\]]+)\]/.exec(c.utility)?.[1];
        const family =
          /^(bg|text|border|fill|stroke|ring|outline|from|to|via|shadow|accent|caret)\b|^\[/.exec(
            c.utility,
          )?.[0];
        if (value === undefined || family === undefined) continue;
        const color = colorsIn(value.replaceAll("_", " "))[0];
        if (color === undefined) continue;
        const property =
          {
            bg: "background",
            border: "border",
            ring: "outline",
            outline: "outline",
            shadow: "box-shadow",
          }[family] ?? "color";
        const part = partOf(property, color, "", surface);
        yield {
          at: c.at,
          found: c.token,
          write:
            surface === "product"
              ? inState(
                  c,
                  `${family === "[" ? "text" : family}-(${NAMES.product[part].slice(4, -1)})`,
                )
              : NAMES[surface][part],
        };
      }
    }
}

export const fixedColor: Rule = {
  id: "fixed-color",
  level: "problem",
  weight: 90,
  surfaces: ["product", "app-tsx", "app-plain"],
  says: "colour written out instead of taken from the theme",
  why: "The page keeps this colour when the person changes theme, accent or light and dark, and can become unreadable.",
  how: "A literal colour in a style, a palette class or a custom property; a var() fallback, a mask, a picture and a colour that never reaches a style do not count.",
  instead: {
    product:
      "a semantic token: `bg-muted`, `text-muted-foreground`, `border-border`, `text-destructive`",
    "app-tsx":
      "`color: var(--ui-fg)`, `background: var(--ui-surface)`, `border-color: var(--ui-line)`, `var(--ui-tone-danger-fg)`",
    "app-plain":
      "`color: var(--wb-fg)`, `background: var(--wb-surface)`, `border-color: var(--wb-border)`, `var(--wb-tone-danger-fg)`",
  },
  bad: { surface: "app-plain", path: "ui/style.css", text: ".error {\n  color: #a13f38;\n}\n" },
  good: {
    surface: "app-plain",
    path: "ui/style.css",
    text: ".error {\n  color: var(--wb-tone-danger-fg, #a13f38);\n}\n",
  },
  *find(source, context) {
    const { surface } = context;
    if (surface === "standalone") return;
    yield* inClasses(source, context);
    for (const d of source.declarations) {
      if (!COLOURED.test(d.property)) continue;
      const around = d.rule?.atRules ?? [];
      if (around.some((rule) => /^@media print\b/.test(rule))) continue;
      // A theme's own token definitions are where a colour is written once.
      if (
        surface === "product" &&
        d.property.startsWith("--") &&
        d.rule !== null &&
        (around.some((rule) => /^@theme\b/.test(rule)) ||
          /\[data-(theme|accent)/.test(d.rule.selector))
      )
        continue;
      const value = dropFallbacks(d.value, (name) => isSet(name, context));
      const colors = colorsIn(value);
      // A word in a custom property is a colour only when it is the whole value.
      const literal = colors.find(
        (c) =>
          !(c.grey && /color-mix\(/.test(value) && /var\(/.test(value)) &&
          !(d.property.startsWith("--") && /^[a-z]+$/i.test(c.text) && c.text !== value.trim()),
      );
      if (literal === undefined || /^mask/.test(d.property) || isPicture(d.element)) continue;
      // A phone reads a code by its black and white.
      if (d.element !== null && /QR|Barcode/i.test(componentAt(source, d.element.at))) continue;
      yield {
        at: d.valueAt + literal.at,
        found: `${d.property}: ${literal.text}`,
        write: NAMES[surface][partOf(d.property, literal, d.rule?.selector ?? "", surface)],
      };
    }
  },
};
