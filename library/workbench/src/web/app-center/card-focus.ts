/** The page's cards as the page finds them. */

/** A card of the page: an app's (in the grid, a group or a copy of it) or a group's. */
export const CARD = "li:is([data-app], [data-app-copy], [data-folder]) > button";

/** The page's cards, in the order they are shown; those behind a search's results are not. */
export const cardsIn = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(CARD)].filter((card) => card.closest("[inert]") === null);
