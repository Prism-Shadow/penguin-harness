/**
 * An Agent's row on the Agents page (agents-page.tsx): its "More actions" menu, opened the way a
 * pointer opens the kit's menus, and the reason an off control points to.
 */
import { en } from "@prismshadow/penguin-web/internal";
import { run, settle } from "./dom";

/** A press as the pointer delivers it, pointer events included (what the kit's menus listen to). */
export async function pressAll(element: Element): Promise<void> {
  await run(() => {
    for (const kind of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      const Event =
        kind.startsWith("pointer") && typeof PointerEvent === "function"
          ? PointerEvent
          : MouseEvent;
      element.dispatchEvent(new Event(kind, { bubbles: true, cancelable: true, button: 0 }));
    }
  });
}

/** The row's menu trigger. */
export function cardMenuButton(card: HTMLElement): HTMLButtonElement {
  const prefix = en.agent.actionsFor("");
  const found = [...card.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
    (b.getAttribute("aria-label") ?? "").startsWith(prefix),
  );
  if (found === undefined) throw new Error("no actions menu on the card");
  return found;
}

/** The items of the open menu, each by its first line. */
export function openMenuItems(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')];
}

/** The open menu's item whose first line is `label`. */
export function openMenuItem(label: string): HTMLElement | undefined {
  return openMenuItems().find((item) => {
    const text = item.textContent ?? "";
    return text === label || text.startsWith(label);
  });
}

/** Opens the card's menu, and returns its items' texts. */
export async function cardMenu(card: HTMLElement): Promise<string[]> {
  await pressAll(cardMenuButton(card));
  return openMenuItems().map((item) => item.textContent ?? "");
}

/** Opens the card's menu and presses `label`. */
export async function pressCardMenu(card: HTMLElement, label: string): Promise<void> {
  await pressAll(cardMenuButton(card));
  const item = openMenuItem(label);
  if (item === undefined) throw new Error(`no menu item ${label}`);
  await pressAll(item);
}

/** Whether the open menu's item `label` is off. */
export const menuItemOff = (label: string): boolean => {
  const item = openMenuItem(label);
  if (item === undefined) throw new Error(`no menu item ${label}`);
  return item.hasAttribute("data-disabled") || item.getAttribute("aria-disabled") === "true";
};

/** Why an off control is off: the sentence its description points to. */
export const reasonOf = (control: Element): string | null => {
  const own = control.getAttribute("aria-description");
  if (own !== null) return own;
  const id = control.getAttribute("aria-describedby");
  return id === null ? null : (document.getElementById(id)?.textContent ?? null);
};

/** Closes the open menu, as Escape does. */
export async function closeMenu(): Promise<void> {
  await run(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
}

/** Whether the card's Delete is off: opens its menu, reads the item, and closes the menu. */
export async function deleteOff(card: HTMLElement): Promise<boolean> {
  await pressAll(cardMenuButton(card));
  const off = menuItemOff(en.agent.deleteAgent);
  await closeMenu();
  return off;
}

/** Waits for an answer that takes a round trip of its own to read. */
export async function waitForAsync(ready: () => Promise<boolean>, rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    if (await ready()) return;
    await settle();
  }
  if (!(await ready())) throw new Error("the page never reached the awaited state");
}

/** Opens the card's menu and presses Delete. */
export const pressDelete = (card: HTMLElement) => pressCardMenu(card, en.agent.deleteAgent);

/** Picks a kit Select option: a mouse press, down then click — the option takes a bare click only once highlighted. */
export async function pressOption(option: HTMLElement): Promise<void> {
  await run(() => option.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
  option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  await run(() =>
    option.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })),
  );
  await settle();
}
