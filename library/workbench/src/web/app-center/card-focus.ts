/**
 * Where the focus goes when the card that had it leaves the page: an app hidden, moved into a group
 * or out of one, a group ungrouped. Left to the browser it would fall to the top of the page, and
 * the next key would start from there.
 *
 * What an action does to a card is told before it (`follow`), with the cards that may take the
 * focus, first choice first. The focus moves once that card is gone: on the page's own update, or,
 * when the action was in a menu or a dialog, as that has faded out (`finalFocus`). Whoever has the
 * focus by then keeps it: another card a person has gone to, or the dialog that a menu's entry
 * opened. An Undo is an action like the others: when it takes away the card that has the focus, the
 * focus goes to what it brought back (`back`).
 *
 * All of it is for the keyboard. With the mouse in hand nothing has the focus after it: a Space
 * would open the card, and a letter typed then searches.
 */
import { mouseInHand } from "@prismshadow/penguin-kit";
import { useCallback, useLayoutEffect, useMemo, useRef } from "react";

/** A card of the page: an app's (in the grid, a group or a copy of it) or a group's. */
export const CARD = "li:is([data-app], [data-app-copy], [data-folder]) > button";

/** The page's cards, in the order they are shown; those behind a search's results are not. */
export const cardsIn = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(CARD)].filter((card) => card.closest("[inert]") === null);

/** A card, or its element's id. */
type CardRef = HTMLElement | string | null | undefined;

const stillThere = (card: CardRef): HTMLElement | null => {
  const found =
    card instanceof HTMLElement && card.isConnected
      ? card
      : document.getElementById(typeof card === "string" ? card : (card?.id ?? ""));
  return found?.closest("[inert]") === null ? found : null;
};

/** The cards nearest to `card`: beside it in its list, then on the page, the next one first. */
export const besides = (card: HTMLElement | null, page: HTMLElement | null): CardRef[] => {
  const item = card?.closest("li");
  const cards = page === null ? [] : cardsIn(page);
  const at = cards.findIndex((other) => other === card);
  return [
    ...[item?.nextElementSibling, item?.previousElementSibling].map((beside) =>
      beside?.querySelector<HTMLElement>(":scope > button"),
    ),
    ...(at < 0 ? [] : [...cards.slice(at + 1), ...cards.slice(0, at).reverse()]),
  ];
};

/** Whether the focus is on no control: on the page, or on the list that keeps it for a gone card. */
const adrift = (at: Element | null): boolean =>
  at === null || at === document.body || at.querySelector(CARD) !== null;

/** The same, or in a menu or dialog that is closing. */
const lost = (): boolean => {
  const at = document.activeElement;
  return adrift(at) || at?.closest("[data-closed]") != null;
};

export function useCardFocus() {
  /** `card` null: nothing has the focus now. */
  const waiting = useRef<{ card: HTMLElement | null; to: CardRef[] } | null>(null);
  const next = useCallback((): HTMLElement | null => {
    if (waiting.current === null || waiting.current.card?.isConnected) return null;
    const { to } = waiting.current;
    waiting.current = null;
    if (mouseInHand()) return null;
    for (const card of to) {
      const found = stillThere(card);
      if (found !== null) return found;
    }
    return null;
  }, []);
  useLayoutEffect(() => {
    if (waiting.current === null || waiting.current.card?.isConnected) return;
    const at = document.activeElement;
    if (adrift(at)) next()?.focus();
    else if (at?.matches(CARD)) waiting.current = null;
  });
  /** For the page's menus and dialogs: where the focus goes as one leaves the page. */
  const finalFocus = useCallback(() => lost() && (next() ?? !mouseInHand()), [next]);
  const follow = useCallback((card: HTMLElement | null, ...to: CardRef[]) => {
    waiting.current = card && { card, to };
  }, []);
  const back = useCallback((...to: CardRef[]) => {
    const at = document.activeElement;
    const card = at instanceof HTMLElement && at.matches(CARD) ? at : null;
    waiting.current = card !== null || adrift(at) ? { card, to } : null;
  }, []);
  return useMemo(() => ({ follow, finalFocus, back }), [follow, finalFocus, back]);
}
