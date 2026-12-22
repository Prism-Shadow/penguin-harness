/**
 * Where the focus goes when the card that had it leaves the page: an app hidden, moved into a group
 * or out of one, a group ungrouped. Left to the browser it would fall to the top of the page, and
 * the next key would start from there.
 *
 * What an action does to a card is told before it (`follow`), with the cards that may take the
 * focus, first choice first. The focus moves once that card is gone: on the page's own update, or,
 * when the action was in a menu or a dialog, as that closes and hands the focus back (`next`). A
 * person who has gone to another card meanwhile stays there.
 */
import { useCallback, useLayoutEffect, useMemo, useRef } from "react";

/** A card of the page: an app's (in the grid, a group or a copy of it) or a group's. */
export const CARD = "li:is([data-app], [data-app-copy], [data-folder]) > button";

/** The page's cards, in the order they are shown; those behind a search's results are not. */
export const cardsIn = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(CARD)].filter((card) => card.closest("[inert]") === null);

/** A card, or its element's id. */
type CardRef = HTMLElement | string | null | undefined;

const stillThere = (card: CardRef): HTMLElement | null =>
  card instanceof HTMLElement && card.isConnected
    ? card
    : document.getElementById(typeof card === "string" ? card : (card?.id ?? ""));

/** The cards beside `card` in its list, the next one first. */
export const besides = (card: HTMLElement | null): CardRef[] => {
  const item = card?.closest("li");
  return [item?.nextElementSibling, item?.previousElementSibling].map((beside) =>
    beside?.querySelector<HTMLElement>(":scope > button"),
  );
};

export function useCardFocus() {
  const waiting = useRef<{ card: HTMLElement; to: CardRef[] } | null>(null);
  const next = useCallback((): HTMLElement | null => {
    if (waiting.current === null || waiting.current.card.isConnected) return null;
    const { to } = waiting.current;
    waiting.current = null;
    for (const card of to) {
      const found = stillThere(card);
      if (found !== null) return found;
    }
    return null;
  }, []);
  useLayoutEffect(() => {
    if (waiting.current === null || waiting.current.card.isConnected) return;
    const at = document.activeElement;
    if (at === null || at === document.body) next()?.focus();
    else if (at.matches(CARD)) waiting.current = null;
  });
  const follow = useCallback((card: HTMLElement | null, ...to: CardRef[]) => {
    waiting.current = card && { card, to };
  }, []);
  return useMemo(() => ({ follow, next }), [follow, next]);
}
