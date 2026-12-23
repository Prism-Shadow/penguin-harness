/**
 * Typing on while the next conversation is not there yet: after the first message was sent from
 * home, and after a conversation or New chat was asked for. Its composer can hold neither focus nor
 * text before its history is in and it is drawn, and by then the box that was typed in is hidden,
 * or belongs to the conversation that was left: what is typed in between would go nowhere.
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
 * For a conversation that was asked for ({@link holdWords}) it holds the words typed on the way, and
 * the composer adds them at its caret, to the draft it may have. An Enter pressed after them sends
 * them there: the first one only, what follows stays in the box. With a draft that the person has
 * not seen yet, nothing goes: it would be sent along.
 *
 * The stand-in can go once the conversation's composer is on screen, with a box that takes text
 * and focus, in the same commit that changes the page: then nothing is left between the two
 * boxes, and `home-send-typing.spec.mjs` passes without it. {@link composed} is needed for as long
 * as home and the conversation have a box each; one box that stays mounted needs neither.
 */
import { useEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import { hasEscLayers } from "@prismshadow/penguin-ui";
import {
  COARSE_POINTER_QUERY,
  kitLayerOpen,
  paletteLeaving,
  readPaste,
  usePageArrival,
} from "@prismshadow/penguin-web/internal";
import { focusHolder } from "./composer-focus-rule";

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
/** Of those, the ones that hold words typed on the way, with what goes along with them. */
const onTheWay = new WeakMap<HTMLTextAreaElement, { message?: string; files: File[] }>();

/** Not drawn, but where `place` was: an input method opens its candidates there. */
function standIn(sessionId: string, place: Element | null): HTMLTextAreaElement {
  const box = document.createElement("textarea");
  box.dataset.nextMessage = sessionId;
  box.tabIndex = -1;
  const at = place?.getBoundingClientRect();
  Object.assign(box.style, {
    position: "fixed",
    left: `${at?.left ?? 0}px`,
    top: `${at?.top ?? 0}px`,
    width: `${at?.width ?? 1}px`,
    height: `${at?.height ?? 1}px`,
    opacity: "0",
    pointerEvents: "none",
  });
  if (place instanceof HTMLTextAreaElement) {
    const { font, padding } = getComputedStyle(place);
    Object.assign(box.style, { font, padding });
    box.placeholder = place.placeholder;
    const label = place.getAttribute("aria-label");
    if (label !== null) box.setAttribute("aria-label", label);
  }
  followComposition(box);
  // One left behind for a conversation that never came on screen keeps its text, not its place.
  for (const left of held.values()) left.remove();
  held.set(sessionId, box);
  return box;
}

/** Whether `page` of the workspace is the conversation `sessionId` (page-layout.ts names them). */
const isPageOf = (page: HTMLElement, sessionId: string) => {
  const id = page.dataset.workspacePage ?? "";
  return id === `chat:${sessionId}` || id.endsWith(`,${JSON.stringify(sessionId)}]`);
};

/** Whether the keyboard is with someone else than the page that was left: a field, a dialog. */
function isInUse(sessionId: string): boolean {
  // The search the conversation was picked in still fades, with the caret in its field.
  if (paletteLeaving()) return false;
  if (hasEscLayers() || kitLayerOpen()) return true;
  const active = document.activeElement;
  if (focusHolder(active, document) !== "typing") return false;
  const page = active!.closest<HTMLElement>("[data-workspace-page]");
  return page === null || isPageOf(page, sessionId);
}

/** Not a word: a key of the page itself, which an empty stand-in would keep from it. */
const PAGE_KEY = /^(Page|Arrow|Home$|End$|Tab$|Escape$)/;

/**
 * Whether a stand-in has the keyboard for a conversation on its way and keeps the key `event`: a
 * letter, an Enter. The conversation need not be brought at once for it.
 */
export function holdsKey({ key, metaKey, ctrlKey }: KeyboardEvent): boolean {
  const box = document.activeElement;
  if (!(box instanceof HTMLTextAreaElement) || !onTheWay.has(box)) return false;
  return !metaKey && !ctrlKey && !(box.value === "" && PAGE_KEY.test(key));
}

/**
 * Takes the keyboard for the conversation `sessionId`, which was asked for and is not on screen
 * yet, unless someone else has it or the primary pointer is a finger. Asked again while the
 * conversation is still on its way, it takes the keyboard back.
 */
export function holdWords(sessionId: string): void {
  if (window.matchMedia?.(COARSE_POINTER_QUERY).matches) return;
  for (const page of document.querySelectorAll<HTMLElement>("[data-pane]"))
    if (isPageOf(page, sessionId)) return;
  const again = held.get(sessionId);
  if (again?.isConnected === true) {
    if (document.activeElement !== again && !isInUse(sessionId)) again.focus();
    return;
  }
  if (isInUse(sessionId)) return;
  const box = standIn(
    sessionId,
    document.querySelector('[data-pane] [data-slot="composer"] textarea'),
  );
  // Words of an earlier time that no composer has taken: they stay in front.
  box.value = again?.value ?? "";
  const along: { message?: string; files: File[] } = {
    files: (again && onTheWay.get(again)?.files) ?? [],
  };
  onTheWay.set(box, along);
  box.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (e.repeat || along.message !== undefined || box.value.trim() === "") return;
      along.message = box.value;
      box.value = "";
    } else if (box.value === "" && PAGE_KEY.test(e.key)) {
      box.blur();
    }
  });
  box.addEventListener("paste", (e) => {
    const paste = e.clipboardData && readPaste(e.clipboardData);
    if (paste?.kind !== "files") return;
    // Their names are not words. The composer takes them as pasted there.
    e.preventDefault();
    along.files.push(...paste.files);
  });
  document.body.append(box);
  box.focus({ preventScroll: true });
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
  const box = standIn(sessionId, from);
  box.value = text;
  // `text` is the end of what `from` holds, so the caret is counted from there.
  const caret = (at: number) => Math.max(0, text.length - (from.value.length - at));
  box.addEventListener("input", () => save(box.value));
  box.addEventListener("keydown", (e) => {
    // As in a composer that is still sending: Enter sends nothing and leaves the text alone.
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) e.preventDefault();
  });
  document.body.append(box);
  box.focus({ preventScroll: true });
  box.setSelectionRange(caret(from.selectionStart), caret(from.selectionEnd));
}

/**
 * Takes the keyboard from the stand-ins of the Sessions `of` picks. What they hold is kept. A
 * message that was to be sent there is words again: the person has gone elsewhere since, and it
 * must not go out by itself whenever they come back.
 */
export function endTyping(of: (sessionId: string) => boolean): void {
  for (const [sessionId, box] of held) {
    if (!of(sessionId)) continue;
    box.remove();
    const along = onTheWay.get(box);
    if (along?.message === undefined) continue;
    box.value = along.message + box.value;
    delete along.message;
  }
}

/**
 * For a composer: follows the compositions in its box, and when it comes on screen as the one of
 * `sessionId`, takes over what was typed for it meanwhile. `put` sets its text, `draft` says as
 * last drawn whether it holds one and sends it; the focus comes along only when the person is still
 * typing.
 */
export function useTypeAhead(
  ref: RefObject<HTMLTextAreaElement | null>,
  rootRef: RefObject<HTMLElement | null>,
  sessionId: string | null,
  put: (text: string) => void,
  draft: RefObject<{ isEmpty: boolean; send(): unknown }>,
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
      const along = onTheWay.get(from);
      held.delete(sessionId);
      if (along === undefined) {
        const { value, selectionStart, selectionEnd } = from;
        flushSync(() => putRef.current(value));
        if (typing) {
          box.focus({ preventScroll: true });
          box.setSelectionRange(selectionStart, selectionEnd);
        }
        from.remove();
        return;
      }
      // At the caret, as if typed there: the box may hold a draft of its own.
      const add = (text: string, back = 0) => {
        if (text === "") return;
        const at = box.selectionStart + text.length;
        const value =
          box.value.slice(0, box.selectionStart) + text + box.value.slice(box.selectionEnd);
        flushSync(() => putRef.current(value));
        box.setSelectionRange(at - back, at - back);
      };
      const { isEmpty } = draft.current;
      if (typing) box.focus({ preventScroll: true });
      if (along.files.length > 0) {
        const clipboardData = new DataTransfer();
        for (const file of along.files) clipboardData.items.add(file);
        box.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true }));
      }
      if (along.message !== undefined) {
        add(along.message);
        if (isEmpty) draft.current.send();
      }
      add(from.value, from.value.length - from.selectionEnd);
      from.remove();
    });
    return () => {
      onScreen = false;
    };
    // `arrival` is no value read here: see composer-autofocus.ts.
  }, [ref, sessionId, arrival, draft]);
}
