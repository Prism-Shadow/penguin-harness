/**
 * One settings list, one kind of icon (owner, 2026-12-24): a list whose rows have line icons in
 * grey tiles has no coloured drawing in it, a plugin's, a provider's or a theme's, and a list of
 * drawings has no grey tile. A person's picture is neither, nor is a checkbox or a row on its way.
 *
 * It reads the page as drawn, so a row that draws its mark itself counts like any other. It runs
 * in a browser (`page.evaluate(mixedIconLists)`) and in jsdom, so it uses nothing outside itself.
 * Search results are links in the sidebar and no such list: there the picture says where a result
 * leads.
 */

/** The lists that have both kinds, as their rows' names with their kinds; none when all is well. */
export function mixedIconLists() {
  const LIST = '[data-slot="inset-group-content"]';
  const DRAWING = [
    "img",
    ".pk-app-icon",
    '[data-slot="model-selector-logo"]',
    // Paint of its own: a theme's swatches, an illustration's fills.
    '[style*="background"]',
    ...["fill", "stroke", "stop-color"].flatMap((paint) => [
      `[${paint}^="#"]`,
      `[${paint}^="rgb"]`,
      `[${paint}^="url"]`,
    ]),
  ].join(", ");
  const kindOf = (media) => {
    if (media.querySelector('[data-slot="avatar"], [data-slot="skeleton"], [role="checkbox"]')) {
      return null;
    }
    // A mask's white and black say what it cuts away; nobody sees them.
    const painted = [...media.querySelectorAll(DRAWING)].some((el) => !el.closest("mask"));
    return painted || media.matches(DRAWING) ? "drawing" : "line";
  };
  return [...document.querySelectorAll(LIST)].flatMap((list) => {
    const rows = [...list.querySelectorAll('[data-slot="item-media"]')]
      .filter((media) => media.closest(LIST) === list)
      .flatMap((media) => {
        const kind = kindOf(media);
        const name = media.parentElement?.querySelector('[data-slot="item-title"]')?.textContent;
        return kind === null ? [] : [{ kind, name: name?.trim() ?? "" }];
      });
    return new Set(rows.map((row) => row.kind)).size > 1
      ? [rows.map((row) => `${row.name}: ${row.kind}`).join(", ")]
      : [];
  });
}
