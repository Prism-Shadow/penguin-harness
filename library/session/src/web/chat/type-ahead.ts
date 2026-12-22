/**
 * Typing on after the first message was sent from home. The page changes to the conversation, whose
 * composer can hold neither focus nor text before its history is in and it is drawn, and by then
 * the box that was typed in is hidden: what is typed in between would go nowhere.
 *
 * A stand-in text box takes the keyboard in the same step that reads what is left on home
 * ({@link holdTyping}). It holds the whole next message, and hands text, caret and focus to the
 * conversation's composer when that comes on screen ({@link useTypeAhead}). It is not drawn, but
 * lies where home's box was, so an input method opens its candidates there; whatever stands in for
 * the composer on screen can show its text (`textarea[data-next-message]`).
 *
 * It has the keyboard only while its conversation is on screen and still being read: it gives it
 * up when the person moves on to another page, or the history could not be read
 * ({@link endTyping}). The text is the conversation's draft, and its composer still takes it.
 *
 * A word being composed (Chinese, Japanese, Korean input) lives in the box it was begun in, and
 * moving the focus would cut it off: both changes wait until it is committed ({@link composed}).
 *
 * The stand-in can go once the conversation's composer is on screen, with a box that takes text
 * and focus, in the same commit that changes the page: then nothing is left between the two
 * boxes, and `home-send-typing.spec.mjs` passes without it. {@link composed} is needed for as long
 * as home and the conversation have a box each; one box that stays mounted needs neither.
 */
import { useEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import { COARSE_POINTER_QUERY, usePageArrival } from "@prismshadow/penguin-web/internal";

/** The text boxes an input method is composing in. */
const composing = new WeakSet<EventTarget>();

/** A box that is taken off the page sends no event for the end of its composition. */
const LOOK_AGAIN_MS = 200;

/** Follows compositions in the text boxes under `root`, until the returned function is called. */
function followComposition(root: HTMLElement): () => void {
  const begin = (e: Event) => void (e.target && composing.add(e.target));
  const end = (e: Event) => void (e.target && composing.delete(e.target));
  root.addEventListener("compositionstart", begin, true);
  root.addEventListener("compositionend", end, true);
  return () => {
    root.removeEventListener("compositionstart", begin, true);
    root.removeEventListener("compositionend", end, true);
  };
}

/** Resolves when no word is being composed in `box`: at once, as a rule. */
export async function composed(box: HTMLTextAreaElement | null): Promise<void> {
  while (box !== null && composing.has(box) && document.activeElement === box) {
    await new Promise<void>((done) => {
      // One task later: the input method is still at work inside the event itself.
      const ended = () => void setTimeout(look);
      const timer = setTimeout(look, LOOK_AGAIN_MS);
      function look() {
        clearTimeout(timer);
        box!.removeEventListener("compositionend", ended);
        done();
      }
      box.addEventListener("compositionend", ended);
    });
  }
}

/** The stand-ins whose text no composer has taken yet, by Session. */
const held = new Map<string, HTMLTextAreaElement>();

/** Whether a stand-in has the keyboard. */
export function typingHeld(): boolean {
  const active = document.activeElement;
  return [...held.values()].some((box) => box === active);
}

/**
 * Takes the keyboard from home's box `from` for the composer of `sessionId`, with `text`, what
 * `from` holds beyond the message sent. `save` keeps the text as the Session's draft on every
 * change. Does nothing when the person is not typing in `from`, nor where the primary pointer is a
 * finger: there the on-screen keyboard closes with the page, as it does on every change of page.
 */
export function holdTyping(
  from: HTMLTextAreaElement | null,
  sessionId: string,
  text: string,
  save: (text: string) => void,
): void {
  if (from === null || document.activeElement !== from) return;
  if (window.matchMedia(COARSE_POINTER_QUERY).matches) return;
  const box = document.createElement("textarea");
  box.dataset.nextMessage = sessionId;
  box.tabIndex = -1;
  box.placeholder = from.placeholder;
  const label = from.getAttribute("aria-label");
  if (label !== null) box.setAttribute("aria-label", label);
  const place = from.getBoundingClientRect();
  const { font, padding } = getComputedStyle(from);
  Object.assign(box.style, {
    position: "fixed",
    left: `${place.left}px`,
    top: `${place.top}px`,
    width: `${place.width}px`,
    height: `${place.height}px`,
    font,
    padding,
    opacity: "0",
    pointerEvents: "none",
  });
  box.value = text;
  // `text` is the end of what `from` holds, so the caret is counted from there.
  const caret = (at: number) => Math.max(0, text.length - (from.value.length - at));
  box.addEventListener("input", () => save(box.value));
  box.addEventListener("keydown", (e) => {
    // As in a composer that is still sending: Enter sends nothing and leaves the text alone.
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) e.preventDefault();
  });
  followComposition(box);
  // One left behind for a conversation that never came on screen keeps its text, not its place.
  for (const left of held.values()) left.remove();
  held.set(sessionId, box);
  document.body.append(box);
  box.focus({ preventScroll: true });
  box.setSelectionRange(caret(from.selectionStart), caret(from.selectionEnd));
}

/** Takes the keyboard from the stand-ins of the Sessions `of` picks. What they hold is kept. */
export function endTyping(of: (sessionId: string) => boolean): void {
  for (const [sessionId, box] of held) if (of(sessionId)) box.remove();
}

/**
 * For a composer: follows the compositions in its box, and when it comes on screen as the one of
 * `sessionId`, takes over what was typed for it meanwhile. `put` sets its text; the focus comes
 * along only when the person is still typing.
 */
export function useTypeAhead(
  ref: RefObject<HTMLTextAreaElement | null>,
  rootRef: RefObject<HTMLElement | null>,
  sessionId: string | null,
  put: (text: string) => void,
): void {
  const putRef = useRef(put);
  putRef.current = put;
  useEffect(() => (rootRef.current ? followComposition(rootRef.current) : undefined), [rootRef]);
  const arrival = usePageArrival();
  useEffect(() => {
    const from = sessionId === null ? undefined : held.get(sessionId);
    if (sessionId === null || from === undefined) return undefined;
    let onScreen = true;
    void composed(from).then(() => {
      const box = ref.current;
      if (!onScreen || box === null || held.get(sessionId) !== from) return;
      const typing = document.activeElement === from;
      const { value, selectionStart, selectionEnd } = from;
      flushSync(() => putRef.current(value));
      if (typing) {
        box.focus({ preventScroll: true });
        box.setSelectionRange(selectionStart, selectionEnd);
      }
      held.delete(sessionId);
      from.remove();
    });
    return () => {
      onScreen = false;
    };
    // `arrival` is no value read here: see composer-autofocus.ts.
  }, [ref, sessionId, arrival]);
}
