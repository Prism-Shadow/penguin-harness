/**
 * The composer's height as the chat page last measured it, which the bottom dock leaves uncovered
 * (bottom-dock-size.ts). The last measurement outlives the composer: switching conversations mounts
 * it anew, and a dock at its ceiling must not leap up meanwhile.
 */
import { useSyncExternalStore } from "react";
import { COARSE_POINTER_QUERY, hasNativeResizeObserver } from "@prismshadow/penguin-web/internal";
import { footLimits } from "./bottom-dock-size";

/** A foot whose text is cut short, one that scrolls, and their limits: the app's styles.css. */
const SHORT = "dock-composer-short";
const SCROLLS = "dock-composer-scroll";
const LIMITS = {
  foot: "--dock-composer-max-height",
  text: "--dock-composer-text-max-height",
  least: "--dock-composer-text-min-height",
};

/** The least height of a list open over the text, as the kit's box keeps it (LIST_LEAST there). */
const LIST_LEAST = 72;

const px = (length: string): number => parseFloat(length) || 0;

/** The list that is open over the text: the "/" commands, the Agents. */
const listIn = (foot: Element) => foot.querySelector<HTMLElement>("[data-composer-list]");

let height = 0;
let byRoom = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The composer's last measured height (px); 0 before the chat page has shown one. */
export function composerHeight(): number {
  return height;
}

/** The same, as a value that re-renders its component when it changes. */
export function useComposerHeight(): number {
  return useSyncExternalStore(subscribe, composerHeight);
}

/**
 * Whether the room around the composer made its last change, and not what is in it: what follows a
 * window does so without a motion of its own.
 */
export function composerChangedByRoom(): boolean {
  return byRoom;
}

function take(foot: HTMLElement, raw: number, room: boolean): void {
  // An expanded message box fills the conversation's room: that is no height a dock leaves clear.
  // A list is open for a moment and takes its room from the messages: the dock stands still.
  if (foot.hasAttribute("data-expanded") || (height > 0 && listIn(foot))) return;
  const next = Math.ceil(raw);
  if (next === 0 || next === height) return;
  height = next;
  byRoom = room;
  for (const listener of listeners) listener();
}

/** The ref the chat page puts on the composer's box, to follow its height while it is mounted. */
export function measureComposer(element: HTMLElement | null): (() => void) | undefined {
  if (element === null) return undefined;
  let width = 0;
  const measure = (entries?: ResizeObserverEntry[]) => {
    const box = entries?.[0]?.borderBoxSize?.[0];
    const rect = box ? null : element.getBoundingClientRect();
    const across = box?.inlineSize ?? rect!.width;
    const reflowed = width > 0 && across !== width;
    width = across;
    take(element, box?.blockSize ?? rect!.height, reflowed);
  };
  if (!hasNativeResizeObserver()) measure();
  const observer = new ResizeObserver(measure);
  observer.observe(element);
  return () => observer.disconnect();
}

/**
 * A resized textarea keeps its old scrollTop until the next keypress. Measures the active end of
 * its selection in a copy of the text, without touching the selection, the focus or the IME.
 * Someone who scrolled away from it keeps their place.
 */
function keepEditingLine(editor: HTMLTextAreaElement, oldTop: number, oldHeight: number): void {
  const style = getComputedStyle(editor);
  const mirror = document.createElement("div");
  Object.assign(mirror.style, {
    position: "fixed",
    top: "0",
    left: "0",
    visibility: "hidden",
    boxSizing: "border-box",
    width: `${editor.clientWidth}px`,
    padding: style.padding,
    font: style.font,
    letterSpacing: style.letterSpacing,
    wordSpacing: style.wordSpacing,
    tabSize: style.tabSize,
    whiteSpace: style.whiteSpace,
    overflowWrap: style.overflowWrap,
    wordBreak: style.wordBreak,
    direction: style.direction,
  });
  // The extra character gives an empty last line a measurable caret.
  const text = document.createTextNode(editor.value + "\u200b");
  mirror.append(text);
  editor.after(mirror);
  const caret = document.createRange();
  caret.setStart(
    text,
    editor.selectionDirection === "backward" ? editor.selectionStart : editor.selectionEnd,
  );
  caret.collapse(true);
  const rect = caret.getBoundingClientRect();
  const lineHeight = parseFloat(style.lineHeight);
  const center = rect.top + rect.height / 2 - mirror.getBoundingClientRect().top;
  mirror.remove();
  if (!rect.height || center < oldTop || center > oldTop + oldHeight) return;
  const top = center - lineHeight / 2;
  const bottom = center + lineHeight / 2;
  if (top < editor.scrollTop) editor.scrollTop = Math.floor(top);
  else if (bottom > editor.scrollTop + editor.clientHeight)
    editor.scrollTop = Math.ceil(bottom - editor.clientHeight);
}

/**
 * The same ref while the bottom dock is open: it also gives the page's foot and the text in it
 * their greatest heights (footLimits), so that Send stays in view in a low window. Nothing here
 * reads the dock, or a height the last limit has shortened: the two would answer each other, and
 * one window size would have several arrangements.
 */
export function fitComposer(element: HTMLElement | null): (() => void) | undefined {
  if (element === null) return undefined;
  const content = element.firstElementChild;
  const chat = element.closest<HTMLElement>("[data-prompt-input-room]");
  const area = element.closest<HTMLElement>("[data-dock-area]");
  const host = element.closest<HTMLElement>("[data-dock-host]");
  const editor = element.querySelector<HTMLTextAreaElement>('[data-slot="composer"] textarea');
  if (!(content instanceof HTMLElement) || !chat || !area || !host || !editor)
    return measureComposer(element);

  const showEditor = () => {
    if (!element.classList.contains(SCROLLS)) return;
    const box = element.getBoundingClientRect();
    const field = editor.getBoundingClientRect();
    if (field.top < box.top) element.scrollTop += field.top - box.top;
    else if (field.bottom > box.bottom) element.scrollTop += field.bottom - box.bottom;
  };
  const viewport = window.visualViewport;
  const coarse = window.matchMedia?.(COARSE_POINTER_QUERY);
  let available = 0;
  let width = 0;
  // The text's own least and greatest height, from its style sheet, for the look it was read in.
  let look = "";
  let shortest = 0;
  let tallest = Infinity;
  const fit = () => {
    // Safari can raise the keyboard without resizing the layout viewport. Leave pinch zoom alone.
    const keyboard = viewport && viewport.scale === 1 && viewport.height < window.innerHeight;
    host.style.maxHeight = keyboard
      ? `${Math.max(0, viewport.offsetTop + viewport.height - host.getBoundingClientRect().top)}px`
      : "";
    const room = area.getBoundingClientRect().bottom - chat.getBoundingClientRect().top;
    if (room <= 0 || element.hasAttribute("data-expanded")) return;
    // The first limit comes with the dock a person opens: that is no change of the window's.
    const byRoom = available > 0 && (room !== available || content.offsetWidth !== width);
    available = room;
    width = content.offsetWidth;
    const style = getComputedStyle(editor);
    const edge = px(style.borderTopWidth) + px(style.paddingTop);
    const seen = `${style.fontSize} ${edge}`;
    if (seen !== look) {
      look = seen;
      const short = element.classList.contains(SHORT);
      element.classList.remove(SHORT);
      shortest = px(style.minHeight);
      tallest = px(style.maxHeight) || Infinity;
      element.classList.toggle(SHORT, short);
    }
    // As tall as the words ask, whatever the last limit has left of them.
    const words = editor.scrollHeight + editor.offsetHeight - editor.clientHeight;
    const text = Math.min(Math.max(words, shortest), tallest);
    const foot = getComputedStyle(element);
    const list = listIn(element)?.offsetHeight ?? 0;
    const space = {
      room,
      around:
        content.getBoundingClientRect().height +
        px(foot.paddingTop) +
        px(foot.paddingBottom) -
        editor.getBoundingClientRect().height -
        list,
      text,
      line: edge + (px(style.lineHeight) || text) + px(style.paddingBottom),
      touch: coarse?.matches ?? false,
    };
    const limits = footLimits(space);
    if (list > 0) {
      // The text keeps its height for an open list as long as the list's least fits beside it; the
      // rest of the room is the list's (the kit's own limit).
      const beside = footLimits({
        ...space,
        own: chat.getBoundingClientRect().height,
        around: space.around + Math.min(list, LIST_LEAST),
        text: limits.text ?? text,
      });
      limits.text = beside.text ?? limits.text;
      limits.foot = beside.foot;
    }
    const least = limits.text === null ? null : Math.min(shortest, limits.text);
    const oldHeight = editor.clientHeight;
    const oldTop = editor.scrollTop;
    let resized = false;
    for (const [name, height] of [
      [LIMITS.foot, limits.foot],
      [LIMITS.text, limits.text],
      [LIMITS.least, least],
    ] as const) {
      const next = height === null ? "" : `${height}px`;
      if (element.style.getPropertyValue(name) === next) continue;
      element.style.setProperty(name, next);
      resized = true;
    }
    element.classList.toggle(SHORT, limits.text !== null);
    element.classList.toggle(SCROLLS, limits.foot !== null);
    if (resized) take(element, element.getBoundingClientRect().height, byRoom);
    if (resized && document.activeElement === editor && editor.clientHeight < oldHeight)
      keepEditingLine(editor, oldTop, oldHeight);
    if (resized || document.activeElement === editor) showEditor();
  };
  if (!hasNativeResizeObserver()) fit();
  const observer = new ResizeObserver(fit);
  for (const node of [area, chat, content, editor]) observer.observe(node);
  viewport?.addEventListener("resize", fit);
  viewport?.addEventListener("scroll", fit);
  editor.addEventListener("focus", showEditor);
  const stopMeasuring = measureComposer(element);
  return () => {
    observer.disconnect();
    viewport?.removeEventListener("resize", fit);
    viewport?.removeEventListener("scroll", fit);
    editor.removeEventListener("focus", showEditor);
    stopMeasuring?.();
    element.classList.remove(SHORT, SCROLLS);
    for (const name of Object.values(LIMITS)) element.style.removeProperty(name);
    host.style.maxHeight = "";
  };
}
