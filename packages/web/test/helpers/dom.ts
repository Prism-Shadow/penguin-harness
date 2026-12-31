/**
 * A live DOM for the few suites whose behaviour is an interaction across React's commit: a leave
 * that asks before it goes, a dialog's close through the guard, a form's Save turning live as the
 * user types. Everything else in this package stays in Node with static markup and pure modules.
 *
 * A suite opts in with the `@vitest-environment jsdom` docblock on its first line, renders with
 * {@link mount}, and drives the page the way a user does — {@link click}, {@link type},
 * {@link pressEscape} — through the real event path React listens on. Every helper wraps its
 * work in `act`, so effects have run and state has settled by the time it returns. A node suite
 * that only asks where a click landed uses the stand-in elements of `fake-dom.ts`.
 */
import { vi } from "vitest";
import { act, type ReactElement } from "react";

import { createRoot, type Root } from "react-dom/client";
import { resetReadStores } from "../../src/lib/read-store";

// React only flushes effects inside `act` when told it is running under a test.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The data router builds a `Request` for every navigation, carrying an AbortSignal. Under jsdom
// that signal is jsdom's own, and Node's `Request` refuses a signal from another realm. Nothing
// in these suites loads data through the router, so the signal is dropped.
const NodeRequest = globalThis.Request;
globalThis.Request = class extends NodeRequest {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    const { signal: _signal, ...rest } = init ?? {};
    super(input, rest);
  }
};

// jsdom lays nothing out and has no `scrollIntoView`; a dialog that brings a message into view
// (an upload's refusal at the foot of a scrolling body) would throw. Here it does nothing.
if (typeof Element !== "undefined") {
  const proto: Partial<Pick<Element, "scrollIntoView">> = Element.prototype;
  proto.scrollIntoView ??= () => {};
}

// Nor has it a `ResizeObserver`, which a control that fits itself to its own width starts on
// mount (the breadcrumb strip, a files browser's layout). With nothing laid out there is nothing
// to observe, so a silent one stands in.
if (typeof window !== "undefined") {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  // Nor the clock of its frames: here every look at it is another frame.
  Object.defineProperty(document, "timeline", {
    value: {
      get currentTime() {
        return performance.now();
      },
    },
  });
}

export interface Mounted {
  /** The element the tree renders into; portaled dialogs land in `document.body` beside it. */
  container: HTMLElement;
  /** Renders a new element into the same root, keeping the state of what stays mounted. */
  rerender(element: ReactElement): Promise<void>;
  unmount(): Promise<void>;
}

const roots = new Set<{ root: Root; container: HTMLElement }>();

/** Renders `element` into a fresh container attached to the document. */
export async function mount(element: ReactElement): Promise<Mounted> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const entry = { root, container };
  roots.add(entry);
  await act(async () => {
    root.render(element);
  });
  return {
    container,
    rerender: async (next) => {
      await act(async () => {
        root.render(next);
      });
    },
    unmount: async () => {
      if (!roots.delete(entry)) return;
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

/**
 * Unmounts every tree a test mounted, and drops what the read stores hold in memory, so the next
 * test starts as a fresh page load (storage is the test's to clear); call it from `afterEach`.
 */
export async function unmountAll(): Promise<void> {
  for (const { root, container } of [...roots]) {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
  roots.clear();
  document.body.innerHTML = "";
  resetReadStores();
}

/** Lets pending promises (a request's answer, an awaited prompt) settle and React commit. */
export async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Runs `work` (a navigation, a store write) the way an event would: inside `act`, then settled. */
export async function run(work: () => unknown): Promise<void> {
  await act(async () => {
    await work();
  });
  await settle();
}

/** Settles until `ready` holds (a request chain answering), failing after a bounded number of rounds. */
export async function waitFor(ready: () => boolean, rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    if (ready()) return;
    await settle();
  }
  if (!ready()) throw new Error("the page never reached the awaited state");
}

/**
 * Lets real time pass until `ready` holds: for a state reached at the end of a motion (a row
 * removed once its exit fade ends, a line that settles a frame or two after its run), which
 * timers and animation frames carry rather than promises. Fails after `ms` (default 2s, far past
 * the longest motion token).
 */
export async function waitForMotion(ready: () => boolean, ms = 2000): Promise<void> {
  const until = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > until) throw new Error("the page never reached the awaited state");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 16));
    });
  }
}

/** A click, as the pointer delivers it. */
export async function click(element: Element): Promise<void> {
  const init = { bubbles: true, cancelable: true, button: 0 };
  await act(async () => {
    element.dispatchEvent(new MouseEvent("mousedown", init));
    element.dispatchEvent(new MouseEvent("mouseup", init));
    element.dispatchEvent(new MouseEvent("click", init));
  });
  await settle();
  // A menu opens on such a press at once, and is asked to open again in the next frame, for Base UI
  // waits a frame after the mouse goes down. What is chosen before that frame would open it anew.
  if (element.closest("[aria-haspopup]") !== null && !vi.isFakeTimers())
    await act(async () => void (await new Promise((done) => requestAnimationFrame(done))));
}

/**
 * A press on the scrim behind a dialog: what closes it from outside. The UI package's scrim
 * listens for the mouse going down on it; a kit dialog's (Base UI) dismisses on a press that
 * starts and ends outside its popup, so the press is a whole pointer and mouse sequence.
 */
export async function pressScrim(): Promise<void> {
  const scrims = document.querySelectorAll(
    '.ui-scrim, [data-slot="dialog-overlay"], [data-slot="alert-dialog-overlay"], [data-slot="sheet-overlay"]',
  );
  const top = scrims[scrims.length - 1];
  if (top === undefined) throw new Error("no dialog scrim on screen");
  const init = { bubbles: true, cancelable: true, button: 0 };
  // jsdom may have no PointerEvent: a MouseEvent of the pointer type stands in.
  const pointer = (type: string) =>
    typeof PointerEvent === "function"
      ? new PointerEvent(type, { ...init, pointerType: "mouse" })
      : new MouseEvent(type, init);
  await act(async () => {
    if (!top.classList.contains("ui-scrim")) top.dispatchEvent(pointer("pointerdown"));
    top.dispatchEvent(new MouseEvent("mousedown", init));
    if (!top.classList.contains("ui-scrim")) {
      top.dispatchEvent(pointer("pointerup"));
      top.dispatchEvent(new MouseEvent("mouseup", init));
      top.dispatchEvent(new MouseEvent("click", init));
    }
  });
  await settle();
}

/**
 * An Escape press. The UI package's dialogs listen on the window, a kit dialog (Base UI) on its
 * document, so the key goes down where the focus is and bubbles up to both.
 */
export async function pressEscape(): Promise<void> {
  const target = document.activeElement ?? document.body;
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  await settle();
}

/**
 * Replaces a text field's value the way typing does: through the native setter React tracks,
 * then the `input` event its `onChange` listens to.
 */
export async function type(field: Element, value: string): Promise<void> {
  const proto =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter === undefined) throw new Error("not a text field");
  await act(async () => {
    setter.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Pastes `value` over all of a field's text in one step. The browser says where before it does. */
export async function pasteOver(
  field: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): Promise<void> {
  await run(() => {
    field.setSelectionRange(0, field.value.length);
    field.dispatchEvent(new Event("beforeinput", { bubbles: true, cancelable: true }));
  });
  await type(field, value);
}

/**
 * Composes `steps` in `box` at `at` as Chromium says it: from the second letter on, what is composed
 * so far is selected as the edit begins, and the end comes after the last letter. `after` runs
 * behind each step. With `isOpen` the last one is never confirmed.
 */
export async function compose(
  box: HTMLTextAreaElement,
  at: number,
  steps: readonly string[],
  {
    after = async () => {},
    isOpen = false,
  }: { after?: () => Promise<unknown>; isOpen?: boolean } = {},
): Promise<void> {
  const [front, behind] = [box.value.slice(0, at), box.value.slice(at)];
  const say = (event: Event) => run(() => void box.dispatchEvent(event));
  const { set } = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!;
  box.setSelectionRange(at, at);
  await say(new CompositionEvent("compositionstart", { bubbles: true }));
  let length = 0;
  for (const step of steps) {
    box.setSelectionRange(at, at + length);
    await say(new InputEvent("beforeinput", { bubbles: true, isComposing: true }));
    await run(() => {
      set!.call(box, front + step + behind);
      ({ length } = step);
      box.setSelectionRange(at + length, at + length);
      box.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
    });
    await after();
  }
  if (!isOpen) await say(new CompositionEvent("compositionend", { bubbles: true }));
}

/**
 * Picks `file` in a file input the way the browser's chooser hands it over: the input's `files`
 * hold it, then the `change` event its `onChange` listens to fires.
 */
export async function pickFile(input: HTMLInputElement, file: File): Promise<void> {
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

/** The button whose visible text or accessible name is `name`, anywhere in the document. */
/** A button's names: its text, its `aria-label`, and the text its `aria-labelledby` points at. */
function buttonNames(b: HTMLButtonElement): string[] {
  const by = (b.getAttribute("aria-labelledby") ?? "")
    .split(/\s+/)
    .filter((id) => id !== "")
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
    .join(" ");
  return [b.textContent?.trim() ?? "", b.getAttribute("aria-label") ?? "", by];
}

export function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find((b) => buttonNames(b).includes(name));
  if (found === undefined) throw new Error(`no button named ${JSON.stringify(name)}`);
  return found;
}

/** Whether a button with that name is on screen. */
export function hasButton(name: string): boolean {
  return [...document.querySelectorAll("button")].some((b) => buttonNames(b).includes(name));
}

/** A menu entry's words, without the key that stands at its end. */
export function entryWords(entry: Element): string {
  const words = entry.cloneNode(true) as Element;
  words.querySelector('[data-slot="menu-hotkey"]')?.remove();
  return words.textContent?.trim() ?? "";
}

/** What a menu entry reads first: its label, before a description or why it can't be used. */
const entryLabel = (entry: Element) =>
  document.createTreeWalker(entry, NodeFilter.SHOW_TEXT).nextNode()?.textContent?.trim();

/** The row of an open menu whose label (its own line, apart from any description) is `label`. */
export function menuItem(label: string): HTMLElement {
  const rows = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')];
  const found = rows.find(
    (row) =>
      entryWords(row) === label ||
      entryLabel(row) === label ||
      [...row.querySelectorAll("span")].some(
        (line) => line.children.length === 0 && line.textContent?.trim() === label,
      ),
  );
  if (found === undefined) throw new Error(`no menu item labelled ${JSON.stringify(label)}`);
  return found;
}

/** The text field named `label` (its `aria-label`, or the label it is associated with). */
export function field(
  label: string,
  scope: ParentNode = document,
): HTMLInputElement | HTMLTextAreaElement {
  const fields = [
    ...scope.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea"),
  ];
  const found = fields.find(
    (f) =>
      f.getAttribute("aria-label") === label ||
      [...(f.labels ?? [])].some((l) => l.textContent?.includes(label)),
  );
  if (found === undefined) throw new Error(`no field labelled ${JSON.stringify(label)}`);
  return found;
}

/** The field of that name in the dialog on top, where the page behind it has one of the same name. */
export function dialogField(label: string): HTMLInputElement | HTMLTextAreaElement {
  return field(label, dialogs().at(-1) ?? document);
}

/** The switch named `label`. */
export function switchNamed(label: string): HTMLButtonElement {
  // The UI package's switch is a button; the kit's (Base UI) carries the role on its own element.
  const found = [...document.querySelectorAll<HTMLButtonElement>('[role="switch"]')].find(
    (s) => s.getAttribute("aria-label") === label,
  );
  if (found === undefined) throw new Error(`no switch named ${JSON.stringify(label)}`);
  return found;
}

/** The open dialogs, topmost last. */
export function dialogs(): HTMLElement[] {
  // A confirmation drawn by the kit is an alert dialog.
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]')];
}

/**
 * The words assistive technology reads in a node: its text, minus anything hidden from it
 * (`aria-hidden`) — a mark that draws a count as a figure and says it as a sentence reads as the
 * sentence.
 */
export function spokenText(node: Element): string {
  const copy = node.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent ?? "";
}

/** What {@link watchText} has seen. */
export interface TextWatch {
  /** Every text the node has shown, in order, each differing from the one before it. */
  texts(): string[];
  stop(): void;
}

/**
 * A status-sequence probe: records the text of the first node matching `selector` each time it
 * changes, from the first moment one is there. A test then asserts the whole sequence — a
 * status that went "Installed" → "Available" → "Installed" reads as three entries, where a check
 * of the final state alone would pass. A node that goes away after it was there reads as an
 * empty text (a placeholder took its place), and one put back as a new entry.
 *
 * The node is read once per batch of DOM changes (a MutationObserver), which is what a browser
 * could paint: two changes within one task that undo each other were never on screen. `read`
 * says what of the node counts as its text (its `textContent` unless told otherwise; {@link
 * spokenText} for a mark whose words are for assistive technology alone).
 */
export function watchText(
  selector: string,
  read: (node: Element) => string = (node) => node.textContent ?? "",
): TextWatch {
  const seen: string[] = [];
  let present = false;
  const look = () => {
    const node = document.querySelector(selector);
    if (node === null && !present) return;
    present = true;
    const text = node === null ? "" : read(node);
    if (seen.at(-1) !== text) seen.push(text);
  };
  const observer = new MutationObserver(look);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  });
  look();
  return {
    texts: () => {
      if (observer.takeRecords().length > 0) look();
      return [...seen];
    },
    stop: () => {
      if (observer.takeRecords().length > 0) look();
      observer.disconnect();
    },
  };
}
