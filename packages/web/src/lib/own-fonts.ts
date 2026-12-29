/**
 * The page's sheet for the reader's own fonts: one `<style>` with an `@font-face` for each kind of
 * text they have named one for. Which of them show is said by the root's attributes; one that
 * nothing is written in is never fetched. The pre-paint script writes the same element, so after a
 * reload it is found as it should be and the fonts are not asked for twice.
 */
import {
  OWN_FONTS_ATTR,
  OWN_FONT_KINDS,
  ownFontFace,
  type OwnFonts,
} from "@prismshadow/penguin-kit/boot";

export function syncOwnFonts(doc: Document, fonts: OwnFonts): void {
  const css = OWN_FONT_KINDS.map((kind) => {
    const font = fonts[kind];
    return font === undefined ? "" : ownFontFace(kind, font);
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
