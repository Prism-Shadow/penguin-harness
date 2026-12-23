/**
 * The page's sheet for the reader's own fonts: one `<style>` of `@font-face` rules, for the kinds
 * whose choice is "own". The pre-paint script writes the same element, so after a reload it is
 * found as it should be and the fonts are not asked for twice.
 */
import {
  OWN_FONT,
  OWN_FONTS_ATTR,
  OWN_FONT_KINDS,
  ownFontFace,
  type OwnFontKind,
  type OwnFonts,
} from "@prismshadow/penguin-ui/boot";

export function syncOwnFonts(
  doc: Document,
  choices: Readonly<Record<OwnFontKind, string>>,
  fonts: OwnFonts,
): void {
  const css = OWN_FONT_KINDS.map((kind) => {
    const font = fonts[kind];
    return choices[kind] === OWN_FONT && font !== undefined ? ownFontFace(kind, font) : "";
  }).join("");
  let style = doc.head.querySelector(`style[${OWN_FONTS_ATTR}]`);
  if (css === "") return style?.remove();
  if (style === null) {
    style = doc.createElement("style");
    style.setAttribute(OWN_FONTS_ATTR, "");
    doc.head.append(style);
  }
  if (style.textContent !== css) style.textContent = css;
}
