/**
 * Lets a message box take in words that another device or window wrote into its draft, while
 * someone may be typing in it (account-sync/box-draft.ts decides which words).
 *
 * They wait while an input method composes, whose text a change would break off, and while a
 * message leaves the box. With them the box begins a new undo history.
 */
import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";
import type { ShowText } from "./account-sync/box-draft";
import { replaceText } from "./replace-text";

/** The draft's side: who has the words. */
export interface OutsideWords {
  /** The box on screen, which is given the words through `show`; null once it has gone. */
  attach: (show: ShowText | null) => void;
  /** The box can take words in again: it may have refused some. */
  retry: () => void;
}

export function useOutsideWords(
  words: OutsideWords | undefined,
  field: RefObject<HTMLTextAreaElement | null>,
  {
    leaving,
    show,
    canShow = () => true,
  }: {
    /** A message is on its way out of the box. */
    leaving: boolean;
    /** Sets the box's text. */
    show: (text: string) => void;
    /** Whether the box can hold that text as it is now. */
    canShow?: (text: string) => boolean;
  },
): {
  composition: { onCompositionStart: () => void; onCompositionEnd: () => void };
} {
  const composing = useRef(false);
  const latest = useRef({ leaving, show, canShow });
  latest.current = { leaving, show, canShow };

  const take = useCallback<ShowText>(
    (next, place) => {
      const el = field.current;
      if (el === null || composing.current) return false;
      if (latest.current.leaving || !latest.current.canShow(next)) return false;
      replaceText(el, next, place);
      latest.current.show(next);
      return true;
    },
    [field],
  );

  useEffect(() => {
    if (words === undefined) return undefined;
    words.attach(take);
    return () => words.attach(null);
  }, [words, take]);
  useEffect(() => {
    if (!leaving) words?.retry();
  }, [words, leaving]);

  const composition = useMemo(
    () => ({
      onCompositionStart: () => void (composing.current = true),
      onCompositionEnd: () => {
        composing.current = false;
        // After the input method's own last change of the box.
        window.setTimeout(() => {
          if (!composing.current) words?.retry();
        }, 0);
      },
    }),
    [words],
  );
  return { composition };
}
