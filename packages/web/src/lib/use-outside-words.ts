/**
 * Lets a message box take in words that another device or window wrote into its draft, while
 * someone may be typing in it (account-sync/box-draft.ts decides which words).
 *
 * They wait while an input method composes, whose text a change would break off, and while a
 * message leaves the box. Their insertion is one step of the box's undo history. Undoing it takes
 * them out of this box alone.
 */
import { useCallback, useEffect, useMemo, useRef, type ChangeEvent, type RefObject } from "react";
import type { ShowText } from "./account-sync/box-draft";
import { replaceText } from "./replace-text";

/** The draft's side: who has the words. */
export interface OutsideWords {
  /** The box on screen, which is given the words through `show`; null once it has gone. */
  attach: (show: ShowText | null) => void;
  /** The box can take words in again: it may have refused some. */
  retry: () => void;
  /** Their insertion was undone, and the box reads `text` again; what was typed before counts. */
  undone: (text: string) => void;
}

/** Insertions whose undo is recognised. */
const REMEMBERED = 20;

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
  /** What made the box's text change from `before`: such an insertion, its undo, or the person. */
  causeOf: (event: ChangeEvent<HTMLTextAreaElement>, before: string) => "taken" | "undone" | null;
  composition: { onCompositionStart: () => void; onCompositionEnd: () => void };
} {
  const composing = useRef(false);
  const taking = useRef(false);
  const undoing = useRef(false);
  const taken = useRef<Array<{ before: string; after: string }>>([]);
  const latest = useRef({ leaving, show, canShow });
  latest.current = { leaving, show, canShow };

  const take = useCallback<ShowText>(
    (next, place) => {
      const el = field.current;
      if (el === null || composing.current || undoing.current) return false;
      if (latest.current.leaving || !latest.current.canShow(next)) return false;
      const before = el.value;
      taking.current = true;
      const { done, restore } = replaceText(el, next, place);
      taking.current = false;
      if (done) taken.current = [...taken.current, { before, after: next }].slice(-REMEMBERED);
      else {
        latest.current.show(next);
        requestAnimationFrame(() => {
          if (el.value === next) restore();
        });
      }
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

  const causeOf = useCallback((event: ChangeEvent<HTMLTextAreaElement>, before: string) => {
    if (taking.current) return "taken";
    if ((event.nativeEvent as InputEvent).inputType !== "historyUndo") return null;
    const now = event.target.value;
    if (!taken.current.some((step) => step.before === now && step.after === before)) return null;
    undoing.current = true;
    queueMicrotask(() => (undoing.current = false));
    return "undone";
  }, []);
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
  return { causeOf, composition };
}
