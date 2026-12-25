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
 * A menu that is open has the keyboard, also in the moment before it takes the focus: a box that took
 * the focus then would get the letter meant for an entry. The stand-in keeps its words until the menu
 * closes, which gives the focus back to it ({@link free}). A message sent in it doesn't wait.
 *
 * For a conversation that was asked for ({@link holdWords}) it holds the words typed on the way, and
 * the composer adds them at its caret, to the draft it may have.
 *
 * An Enter in either sends the words as soon as the composer can: the first one only, what follows
 * stays in the box. With a draft that the person has not seen yet, nothing goes: it would be sent
 * along.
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
  isSessionLeft,
  kitLayerOpen,
  kitMenuOpen,
  menusClosed,
  paletteLeaving,
  readPaste,
  usePageArrival,
} from "@prismshadow/penguin-web/internal";
import { focusHolder } from "./composer-focus-rule";
import type { HeldDraft } from "./session-box-draft";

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

/**
 * Resolves when `box` can hand over its words and the focus: no word is composed in it, no menu open.
 * A message that was sent in it goes out all the same: an entry of the menu may lead elsewhere.
 */
async function free(box: HTMLTextAreaElement): Promise<void> {
  await composed(box);
  if (!kitMenuOpen() || alongWith.get(box)?.message !== undefined) return;
  await menusClosed();
  await free(box);
}

/** The stand-ins whose text no composer has taken yet, by Session. */
const held = new Map<string, HTMLTextAreaElement>();

/** What a stand-in holds beside its text. */
interface Along {
  /** What stood in it at the first Enter: the composer sends it. */
  message?: string;
  files: File[];
  /** Given while the first message is sent from home: the Session's draft, which the text is. */
  draft?: HeldDraft;
}
const alongWith = new WeakMap<HTMLTextAreaElement, Along>();

/** Not a word: a key of the page itself, which an empty stand-in would keep from it. */
const PAGE_KEY = /^(Page|Arrow|Home$|End$|Tab$|Escape$)/;

const allWords = (box: HTMLTextAreaElement, { message = "" }: Along) =>
  [message, box.value].filter((text) => text !== "").join("\n");

/** A stand-in for the composer of `sessionId`, not on the page yet ({@link show}). */
function standIn(sessionId: string, draft?: HeldDraft): HTMLTextAreaElement {
  const box = document.createElement("textarea");
  box.dataset.nextMessage = sessionId;
  box.tabIndex = -1;
  const along: Along = { files: [], ...(draft && { draft }) };
  alongWith.set(box, along);
  held.set(sessionId, box);
  followComposition(box);
  box.addEventListener("input", () => draft?.save(allWords(box, along)));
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
  return box;
}

/** Puts it on the page, not drawn, under the name `place` has. */
function show(box: HTMLTextAreaElement, place: HTMLTextAreaElement | null): void {
  Object.assign(box.style, {
    position: "fixed",
    inset: "0 auto auto 0",
    width: "1px",
    height: "1px",
    opacity: "0",
    pointerEvents: "none",
  });
  const label = place?.getAttribute("aria-label");
  if (label) box.setAttribute("aria-label", label);
  // One left behind for a conversation that never came on screen keeps its text, not its place.
  for (const left of held.values()) left.remove();
  document.body.append(box);
}

/** Lays it over `place`, in its type: an input method opens its candidates at the caret. */
function layOver(box: HTMLTextAreaElement, place: HTMLTextAreaElement | null): void {
  if (place === null || !place.isConnected) return;
  const { left, top, width, height } = place.getBoundingClientRect();
  const { font, padding } = getComputedStyle(place);
  Object.assign(box.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
    font,
    padding,
  });
  box.placeholder = place.placeholder;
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
  // One that stands in for another conversation: the person has gone on from that one.
  if (active instanceof HTMLTextAreaElement && alongWith.has(active)) return false;
  if (focusHolder(active, document) !== "typing") return false;
  const page = active!.closest<HTMLElement>("[data-workspace-page]");
  return page === null || isPageOf(page, sessionId);
}

/**
 * Whether a stand-in has the keyboard for a conversation on its way and keeps the key `event`: a
 * letter, an Enter. The conversation need not be brought at once for it.
 */
export function holdsKey({ key, metaKey, ctrlKey }: KeyboardEvent): boolean {
  const box = document.activeElement;
  if (!(box instanceof HTMLTextAreaElement) || !alongWith.has(box)) return false;
  return !metaKey && !ctrlKey && !(box.value === "" && PAGE_KEY.test(key));
}

/** The page of the conversation `sessionId`, when it takes the keyboard: on screen, and not left. */
function pageOnScreen(sessionId: string): HTMLElement | undefined {
  if (isSessionLeft(sessionId)) return undefined;
  const pages = document.querySelectorAll<HTMLElement>("[data-pane]");
  return [...pages].find((page) => isPageOf(page, sessionId));
}

/**
 * Gives the keyboard to the conversation `sessionId`, whose row was pressed: to its own box when it
 * is the one on screen, as after a click on another that was taken back at once, and until it is
 * there to one that stands in ({@link holdWords}).
 */
export function typeInto(sessionId: string): void {
  const page = pageOnScreen(sessionId);
  if (page === undefined) return holdWords(sessionId);
  if (window.matchMedia?.(COARSE_POINTER_QUERY).matches || isInUse(sessionId)) return;
  // Pressed with a key, the row keeps the keyboard: a second Enter would send the draft in the box.
  if (document.activeElement?.matches(":not(textarea):focus-visible")) return;
  // Words that still wait for the box come before the next ones.
  const waiting = held.get(sessionId);
  const box = waiting?.isConnected
    ? waiting
    : page.querySelector<HTMLElement>('[data-slot="composer"] textarea');
  box?.focus({ preventScroll: true });
}

/**
 * Takes the keyboard for the conversation `sessionId`, which was asked for and is not on screen
 * yet, unless someone else has it or the primary pointer is a finger. Asked again while the
 * conversation is still on its way, it takes the keyboard back.
 */
export function holdWords(sessionId: string): void {
  if (window.matchMedia?.(COARSE_POINTER_QUERY).matches) return;
  if (pageOnScreen(sessionId) !== undefined || isInUse(sessionId)) return;
  const box = held.get(sessionId) ?? standIn(sessionId);
  if (!box.isConnected) {
    const place = document.querySelector<HTMLTextAreaElement>(
      '[data-pane] [data-slot="composer"] textarea',
    );
    show(box, place);
    // The next frame answers a click. Where the box lies is read once that one is painted.
    requestAnimationFrame(() => setTimeout(() => box.isConnected && layOver(box, place)));
  }
  box.focus({ preventScroll: true });
}

/**
 * Takes the keyboard from home's box `from` for the composer of `sessionId`, with `text`, what
 * `from` holds beyond the message sent. The text is saved as the Session's `draft` on every
 * change; the caller saves `text` itself. Does nothing when the person is not typing in `from`,
 * nor where the primary pointer is a finger: there the on-screen keyboard closes with the page, as
 * it does on every change of page.
 */
export function holdTyping(
  from: HTMLTextAreaElement | null,
  sessionId: string,
  text: string,
  draft: HeldDraft,
): void {
  if (from === null || document.activeElement !== from) return;
  if (window.matchMedia(COARSE_POINTER_QUERY).matches) return;
  const box = standIn(sessionId, draft);
  box.value = text;
  // `text` is the end of what `from` holds, so the caret is counted from there.
  const caret = (at: number) => Math.max(0, text.length - (from.value.length - at));
  show(box, from);
  layOver(box, from);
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
    const along = alongWith.get(box)!;
    box.value = allWords(box, along);
    delete along.message;
  }
}

/**
 * For a composer: follows the compositions in its box, and when it comes on screen as the one of
 * `sessionId`, takes over what was typed for it meanwhile. `put` sets its text, `draft` says as
 * last drawn whether it holds one, sends it and goes on with the one of a stand-in; the focus comes
 * along only when the person is still typing.
 */
export function useTypeAhead(
  ref: RefObject<HTMLTextAreaElement | null>,
  rootRef: RefObject<HTMLElement | null>,
  sessionId: string | null,
  put: (text: string) => void,
  draft: RefObject<{
    isEmpty: boolean;
    send(): unknown;
    takeOver?: ((held: HeldDraft) => void) | undefined;
  }>,
): void {
  const putRef = useRef(put);
  putRef.current = put;
  useEffect(() => (rootRef.current ? followComposition(rootRef.current) : undefined), [rootRef]);
  const arrival = usePageArrival();
  useEffect(() => {
    const from = sessionId === null ? undefined : held.get(sessionId);
    if (sessionId === null || from === undefined) return undefined;
    let onScreen = true;
    void free(from).then(() => {
      const box = ref.current;
      if (!onScreen || box === null || held.get(sessionId) !== from) return;
      const typing = document.activeElement === from;
      const { message, files, draft: typedAhead } = alongWith.get(from)!;
      held.delete(sessionId);
      // Before its words come into the box, and before one of them is sent.
      if (typedAhead) draft.current.takeOver?.(typedAhead);
      const hasWords = Boolean(message) || from.value !== "";
      // The words join the box's own draft at the caret. What was typed at home is that draft: it
      // takes its place, in one step, for a box that is empty in between is a draft that was
      // deleted. With no words the selection stays as it was left.
      if (typedAhead && !hasWords) flushSync(() => putRef.current(""));
      else if (hasWords)
        box.setSelectionRange(
          typedAhead ? 0 : box.selectionEnd,
          typedAhead ? box.value.length : box.selectionEnd,
        );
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
      if (files.length > 0) {
        const clipboardData = new DataTransfer();
        for (const file of files) clipboardData.items.add(file);
        box.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true }));
      }
      if (message !== undefined) {
        add(message);
        if (isEmpty || typedAhead) draft.current.send();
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
