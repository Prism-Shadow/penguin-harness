/**
 * The keys that answer a waiting approval from wherever the focus is, the message box included
 * (`approval.allow`, `approval.deny`). They carry a modifier, so nothing a person types answers.
 *
 * One card at a time answers them, and only its buttons show them: the one holding the focus, else
 * the first in view. It must have been that one for ARM_MS, so a card that has just appeared, or
 * has moved up after the one before it was answered, never takes a press meant for something else;
 * its keys show from then on. With no card in view a press brings the first one there and decides
 * nothing: nobody approves what they cannot see.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { RefObject } from "react";
import {
  ariaChord,
  currentPlatform,
  keyboardLayout,
  onCommand,
  useDisplayedBinding,
  usePaneFocus,
  useShortcutLabel,
} from "@prismshadow/penguin-web/internal";

const ARM_MS = 500;

const cards = new Set<HTMLElement>();
let next: HTMLElement | null = null;
let armed = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let release: (() => void) | null = null;
const readers = new Set<() => void>();

const action = (card: Element, decision?: "allow" | "deny") =>
  card.querySelector<HTMLElement>(
    `[data-slot="confirmation-action"]${decision ? `[data-decision="${decision}"]` : ""}`,
  );

/** The cards that wait on a page in front, in reading order, with the one holding the focus first. */
function waiting(): HTMLElement[] {
  const holds = (card: HTMLElement) => card.contains(document.activeElement);
  return [...cards]
    .filter(
      (card) =>
        !card.closest("[inert]") && card.checkVisibility?.({ visibilityProperty: true }) !== false,
    )
    .sort(
      (a, b) =>
        Number(holds(b)) - Number(holds(a)) ||
        (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1),
    );
}

/** What it asks and its buttons can be read, with nothing over them; for a card too tall, its end. */
function inView(card: HTMLElement): boolean {
  const seen = (el: Element | null) => {
    if (!el) return false;
    const { left, top, width, height } = el.getBoundingClientRect();
    const hit = document.elementFromPoint?.(left + width / 2, top + height / 2) ?? null;
    return card.contains(hit);
  };
  const tall = card.getBoundingClientRect().height > window.innerHeight / 2;
  return (
    seen(action(card)) && (tall || seen(card.querySelector('[data-slot="confirmation-title"]')))
  );
}

/** Off a Mac a focused shell keeps every Alt chord: the keys never get here, so none show. */
const shellHasKeys = () =>
  currentPlatform() !== "mac" && document.activeElement?.closest(".xterm") != null;

/** Looks again for the card that answers. Cheap with nothing waiting. */
export function refreshApprovalKeys(): void {
  const card = cards.size && !shellHasKeys() ? (waiting().find(inView) ?? null) : null;
  if (card === next) return;
  next = card;
  armed = false;
  clearTimeout(timer);
  if (card)
    timer = setTimeout(() => {
      armed = true;
      for (const read of readers) read();
    }, ARM_MS);
  for (const read of readers) read();
}

function answer(decision: "allow" | "deny"): boolean {
  const [first] = waiting();
  if (!first) return false;
  refreshApprovalKeys();
  if (!next) first.scrollIntoView({ block: "center" });
  else if (armed) {
    // The button's own click: a decision already on its way takes no second one.
    const button = action(next, decision);
    if (button?.getAttribute("aria-disabled") !== "true") button?.click();
  }
  return true;
}
onCommand("approval.allow", () => answer("allow"));
onCommand("approval.deny", () => answer("deny"));

function add(card: HTMLElement): () => void {
  if (!cards.size) {
    const listening = new AbortController();
    const options = { capture: true, signal: listening.signal };
    for (const type of ["focusin", "focusout", "scrollend"])
      document.addEventListener(type, refreshApprovalKeys, options);
    release = () => listening.abort();
  }
  cards.add(card);
  // Without a layout (a test's document) no card is in view and none takes the keys.
  const seen =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver(refreshApprovalKeys, { threshold: [0, 0.25, 0.5, 0.75, 1] });
  seen?.observe(card);
  return () => {
    seen?.disconnect();
    cards.delete(card);
    if (!cards.size) release?.();
    refreshApprovalKeys();
  };
}

/** Enters a waiting card. Whether it is the one the keys answer now. */
export function useApprovalKeys(ref: RefObject<HTMLElement | null>): boolean {
  const inFront = usePaneFocus();
  useEffect(() => (inFront && ref.current ? add(ref.current) : undefined), [inFront, ref]);
  return useSyncExternalStore(
    (read) => {
      readers.add(read);
      return () => readers.delete(read);
    },
    () => armed && next !== null && next === ref.current,
    () => false,
  );
}

/** One answer's keys, as its button shows them and says them to a screen reader. */
export function useApprovalKey(decision: "allow" | "deny", live: boolean) {
  const id = `approval.${decision}` as const;
  const chord = useDisplayedBinding(id);
  const shortcut = useShortcutLabel(id);
  const letter = decision === "allow" ? "Y" : "N";
  return {
    shortcut,
    "aria-keyshortcuts":
      chord && live
        ? `${ariaChord(chord, currentPlatform(), keyboardLayout() ?? undefined)} ${letter}`
        : letter,
  };
}
