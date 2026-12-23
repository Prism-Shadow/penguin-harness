/**
 * The tab a panel shows in front, for the key that closes it: which panel the keyboard is in, and
 * which of its tabs is meant.
 *
 * The keyboard is in the panel that last had the focus or a press. A press on something that takes
 * no focus (a file's text) counts, and so does the focus that went with a tab just closed, or
 * closing two tabs in a row would close the window at the second key. A menu or a dialog in
 * between changes nothing; any other focus or press outside does.
 *
 * A panel whose front tab has a strip of its own (a terminal's shells, the browser's pages) means
 * the tab in front there. The tab closes by its own Delete key, the kit's way to close a tab from
 * the keyboard, so whatever its × asks first is asked here too.
 *
 * The built-in browser's pages are drawn over the panel from a layer outside it, because a page
 * reloads when it moves in the document: `data-dock-layer` on the layer names the slot it covers,
 * the element with the same `data-dock-slot`.
 */
import { onCommand } from "./shortcuts/dispatcher";

const AWAY = "[inert], [hidden], [data-hidden]";
const PASSING =
  "[role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-slot=tooltip-content]";

/** The panel the keyboard is in; null while it is anywhere else. */
let panel: Element | null = null;
let told = false;
const listeners = new Set<() => void>();

function panelOf(element: Element): Element | null {
  const layer = element.closest("[data-dock-layer]")?.getAttribute("data-dock-layer") ?? null;
  if (layer === null) return element.closest("[data-slot=dock]");
  const slots = document.querySelectorAll(`[data-dock-slot="${CSS.escape(layer)}"]`);
  const shown = [...slots].find((slot) => slot.closest(AWAY) === null);
  return shown?.closest("[data-slot=dock]") ?? null;
}

/** The trigger of the tab in front that can be closed, or null when there is none. */
function tabInFront(): HTMLElement | null {
  if (panel === null || !panel.isConnected || panel.closest(AWAY) !== null) return null;
  const selected = [
    ...panel.querySelectorAll<HTMLElement>(
      "[data-slot=dock-tab][data-closable] [role=tab][aria-selected=true]",
    ),
  ];
  const bodyOf = (tab: HTMLElement) => tab.closest<HTMLElement>("[data-dock-panel]");
  const own = selected.find((tab) => bodyOf(tab) === null);
  if (own === undefined) return null;
  const inner = selected.find(
    (tab) => bodyOf(tab)?.dataset["dockPanel"] === own.dataset["tabId"] && !tab.closest(AWAY),
  );
  return inner ?? own;
}

/** Whether the key would close a tab now, rather than leave the window to close. */
export function hasDockTabInFront(): boolean {
  return tabInFront() !== null;
}

/** Calls `listener` each time {@link hasDockTabInFront} changes; returns its unsubscribe. */
export function subscribeDockTabInFront(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Looks again, and tells the listeners of a change. The focus and presses are followed here; whoever
 * hears of tabs that come and go without either (one opened from the start page, one closed by its
 * ×) calls this once they are drawn.
 */
export function checkDockTabInFront(): void {
  const now = hasDockTabInFront();
  if (now === told) return;
  told = now;
  for (const listener of listeners) listener();
}

function keyboardIn(target: EventTarget | null): void {
  if (!(target instanceof Element) || target === document.body) return;
  if (target.closest(PASSING) === null) panel = panelOf(target);
  checkDockTabInFront();
}

function closeTabInFront(): boolean {
  const tab = tabInFront();
  tab?.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
  // The tab goes when its owner has drawn again.
  setTimeout(checkDockTabInFront, 0);
  return tab !== null;
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  onCommand("dock.closeTab", closeTabInFront, hasDockTabInFront);
  document.addEventListener("focusin", (event) => keyboardIn(event.target), true);
  document.addEventListener("pointerdown", (event) => keyboardIn(event.target), true);
  // A page inside a frame or a guest keeps its events to itself: the window only loses the focus
  // to it, and names the frame.
  window.addEventListener("blur", () => setTimeout(() => keyboardIn(document.activeElement), 0));
  window.addEventListener("focus", checkDockTabInFront);
}
