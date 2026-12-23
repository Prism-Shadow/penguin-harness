/**
 * A pack's stylesheet as the page receives it: a layer over the page is solid, and nothing blurs
 * what is behind it.
 *
 * The app draws menus, popovers, tooltips and toasts solid, for words that show through one stand
 * among its rows. A pack made for the frosted look the base once had still sets a see-through
 * overlay or a blur of its own. Such a pack is not refused and its kept files are not touched; the
 * rule is applied to the copy that is served, so a pack that was installed before it follows it too:
 *
 * - every `backdrop-filter`, and the two tokens a frosted recipe reads its filter from, are left out;
 * - the overlay colour, and the fill a rule gives a floating layer, are laid over the page's own
 *   opaque colour when they may be see-through, so the panel keeps the look it had over an empty
 *   page; an `opacity` on the layer is left out;
 * - a plugin's tile (`data-glass="tile"`) is no layer: its tint on the card under it is its look.
 */
import {
  childrenOf,
  generateCss,
  parseCss,
  type CssAtrule,
  type CssAttributeSelector,
  type CssDeclaration,
  type CssNamed,
  type CssNode,
  type CssParent,
  type CssRule,
  type CssValued,
} from "./css-tree.js";

/** Goes up whenever `solidLayers` answers another sheet for the same pack: it is part of the
    address a pack is served at, and a browser keeps what it got under one for good. */
export const SOLID_LAYERS = 1;

const DROPPED: ReadonlySet<string> = new Set([
  "backdrop-filter",
  "-webkit-backdrop-filter",
  // Their base values, no blur and no saturation, stand instead.
  "--ui-glass-blur",
  "--ui-glass-saturate",
]);
/** The tokens that fill a layer: the app's own floating surfaces, and those of a page that carries
    an older copy of the shared styles. */
const LAYER_FILLS: ReadonlySet<string> = new Set(["--ui-overlay", "--ui-glass-bg"]);
/** The hooks a floating layer carries: the panel, and a notice, which a toast is. */
const LAYER_HOOKS: ReadonlySet<string> = new Set(["ui-glass", "ui-notice"]);

const CSS_WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/i;
/** A colour that is opaque as written: a hex of three or six digits, or a function of plain values
    with no alpha. The fill tokens are made opaque where they are declared. */
const OPAQUE =
  /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})|(?:rgb|hsl|hwb|lab|lch|oklab|oklch)\([^/,()]*\)|var\(--ui-(?:overlay|glass-bg)\))$/i;
/** What a `background` shorthand holds beside its colour. */
const BACKGROUND_KEYWORDS =
  /^(?:none|repeat|repeat-x|repeat-y|no-repeat|space|round|scroll|fixed|local|top|right|bottom|left|center|cover|contain|auto|border-box|padding-box|content-box|text)$/i;
const IMAGE = /(?:url|image-set|gradient)\(/i;

/**
 * `colour` laid over the page's canvas, opaque.
 *
 * CSS has no operator for this, but `color-mix()` weighs each colour by its alpha: a canvas that
 * takes a thousandth of the mix, against the colour at alpha a / (999 (1 - a)), leaves exactly a
 * parts of the colour to 1 - a parts of the canvas. The outer `rgb()` then drops the mix's alpha.
 * 1.00001 keeps an opaque colour from dividing by zero.
 */
const overCanvas = (colour: string) =>
  `rgb(from color-mix(in srgb,rgb(from ${colour} r g b/calc(alpha/(999*(1.00001 - alpha)))) 99.9%,var(--ui-canvas)) r g b/1)`;

const raw = (value: string) => ({ type: "Raw", value }) as CssNode;

/** Written after the pack's own value, which a browser without relative colours keeps: with only
    this one it would draw the panel with no fill at all. */
const solidRule = (property: string, colour: string) =>
  raw(`@supports (color:rgb(from red r g b/1)){${property}:${overCanvas(colour)}}`);

const textOf = (node: CssNode) => generateCss(node).trim();

/** The colour of a `background` shorthand, which only its last layer may name; null for none. */
function backgroundColour(value: CssNode, images: ReadonlySet<string>): string | null {
  let colour: string | null = null;
  for (const node of childrenOf(value)) {
    if (node.type === "Operator") {
      if ((node as CssValued).value === ",") colour = null;
    } else if (node.type === "Hash") {
      colour = textOf(node);
    } else if (node.type === "Identifier") {
      const { name } = node as CssNamed;
      if (!BACKGROUND_KEYWORDS.test(name) && !CSS_WIDE.test(name)) colour = name;
    } else if (node.type === "Function") {
      const text = textOf(node);
      const name = /^var\(\s*(--[\w-]+)/i.exec(text)?.[1];
      if (!IMAGE.test(text) && (name === undefined || !images.has(name))) colour = text;
    }
  }
  return colour;
}

/** Whether the element a selector picks is a floating layer; `outer` answers for its `&`. */
function picksLayer(selector: CssNode, outer: boolean): boolean {
  const parts = childrenOf(selector);
  const subject = parts.slice(parts.findLastIndex((part) => part.type === "Combinator") + 1);
  const tile = subject.some(
    (part) =>
      part.type === "AttributeSelector" &&
      (part as CssAttributeSelector).name.name === "data-glass",
  );
  if (tile) return false;
  return subject.some((part) => {
    if (part.type === "NestingSelector") return outer;
    if (part.type === "ClassSelector") return LAYER_HOOKS.has((part as CssNamed).name);
    if (part.type !== "PseudoClassSelector") return false;
    if (!/^(?:is|where)$/i.test((part as CssNamed).name)) return false;
    return childrenOf(part).some((list) => picksAnyLayer(list, outer));
  });
}
const picksAnyLayer = (list: CssNode, outer: boolean): boolean =>
  childrenOf(list).some((selector) => picksLayer(selector, outer));

/** The custom properties a sheet gives an image: a `background` of one names no colour. */
function imageProperties(node: CssNode, found = new Set<string>()): ReadonlySet<string> {
  for (const child of childrenOf(node)) {
    if (child.type === "Declaration") {
      const { property, value } = child as CssDeclaration;
      if (property.startsWith("--") && IMAGE.test(textOf(value))) found.add(property);
    } else if (child.type === "Rule") {
      imageProperties((child as CssRule).block, found);
    } else if (child.type === "Atrule") {
      const { block } = child as CssAtrule;
      if (block !== null) imageProperties(block, found);
    }
  }
  return found;
}

/** A pack's stylesheet with every layer solid and no blur behind any. */
export function solidLayers(css: string): string {
  const tree = parseCss(css, {
    positions: false,
    filename: "",
    parseCustomProperty: false,
    onParseError: () => {},
  });
  const images = imageProperties(tree);

  const declaration = (node: CssDeclaration, layer: boolean): CssNode[] => {
    const { property } = node;
    if (DROPPED.has(property) || (layer && property === "opacity")) return [];
    const value = textOf(node.value);
    if (LAYER_FILLS.has(property)) {
      if (CSS_WIDE.test(value)) return [];
      return OPAQUE.test(value) ? [node] : [node, solidRule(property, value)];
    }
    if (!layer || (property !== "background" && property !== "background-color")) return [node];
    // Back to the base's fill, which is solid.
    if (/^revert/i.test(value)) return [node];
    const colour =
      property === "background"
        ? backgroundColour(node.value, images)
        : CSS_WIDE.test(value)
          ? null
          : value;
    // With no colour of its own the layer would be a hole: it takes the overlay's.
    if (colour === null) return [node, raw("background-color:var(--ui-overlay);")];
    return OPAQUE.test(colour) ? [node] : [node, solidRule("background-color", colour)];
  };

  const visit = (parent: CssParent, layer: boolean, keyframes: boolean): void => {
    parent.children?.fromArray(
      childrenOf(parent).flatMap((child) => {
        if (child.type === "Declaration") {
          const node = child as CssDeclaration;
          if (keyframes) return DROPPED.has(node.property) ? [] : [node];
          return declaration(node, layer);
        }
        if (child.type === "Rule") {
          const { prelude, block } = child as CssRule;
          visit(block, !keyframes && picksAnyLayer(prelude, layer), keyframes);
        } else if (child.type === "Atrule") {
          const { name, block } = child as CssAtrule;
          if (block !== null) visit(block, layer, name.toLowerCase() === "keyframes");
        }
        return [child];
      }),
    );
  };
  visit(tree, false, false);
  return generateCss(tree);
}
