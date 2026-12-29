/** @vitest-environment jsdom */
/**
 * A conversation that is still being prepared (lib/page-workspace.tsx, lib/page-asked.ts), with the
 * page on screen standing until it is whole.
 *
 * - The page on screen is left from the press on, also before the new address is rendered: the
 *   keyboard is with the box that holds what is typed for the next one (type-ahead.ts in
 *   library/session), and a key that nobody takes does not reach what listens for it there.
 * - Given an entry of a menu led to the next page, that box has the keyboard as the menu closes,
 *   before the menu gives it back to its button, and leaves it alone while the menu stays open.
 * - Given a deletion leads to the next page, that box does not come: what is typed on was meant for
 *   the conversation that has gone. The one a person asks for after it has the box again.
 * - Given the next conversation is pressed meanwhile, then the one pressed past never comes on
 *   screen, and the next does not wait for it.
 */
import { createElement as h, use, useLayoutEffect } from "react";
import { useLocation } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AFTER_DELETE } from "@prismshadow/penguin-library-session/web/lib/leaving-session";
import type { OpenPage } from "../src/lib/page-layout";
import { PageSlot } from "../src/lib/page-slot";
import { usePageWorkspace } from "../src/lib/page-workspace-context";
import { SessionAppDockBody } from "../src/lib/session-app-dock";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider } from "../src/state/theme";
import { agentServer, mountAgentApp } from "./helpers/agent-app";
import { run, settle, unmountAll, waitFor } from "./helpers/dom";
import { WorkspaceWindows } from "./helpers/workspace-windows";

let ready: () => void;
let slow: Promise<void>;
/** What stood on screen, one entry for each commit that changed it. */
let shown: string[];
/** The conversation App Center stands beside, in the panel that the address says nothing of. */
let besides: string | null;
/** How often the slow conversation was begun to be drawn. */
let tries: number;
/** How often others had their turn, and that number for each card that was drawn. */
let turns: number;
let drawnAt: number[];

function Words({ id }: { id: string }) {
  if (id === "chat:slow") {
    tries += 1;
    use(slow);
  }
  return [
    h("textarea", { key: "words" }),
    id === "catalog" && Array.from({ length: CARDS }, (_, key) => h(Card, { key })),
  ];
}
/** App Center's cards: the work of each takes longer than one piece may (5 ms). */
const CARDS = 6;
function Card() {
  const end = performance.now() + 6;
  while (performance.now() < end);
  drawnAt.push(turns);
  return null;
}
function PageArea() {
  const { layout } = usePageWorkspace()!;
  if (useLocation().pathname === "/chat/held") use(slow);
  const visible = layout.visible.join(" ");
  useLayoutEffect(() => void shown.push(visible), [visible]);
  return h(
    "main",
    { "data-page-viewport": "" },
    layout.pages.map(({ id }) => h(PageSlot, { key: id, id, children: h(Words, { id }) })),
    besides !== null && visible === besides && h(InPanel, { pages: layout.pages, host: besides }),
  );
}
function InPanel({ pages, host }: { pages: readonly OpenPage[]; host: string }) {
  return h(
    "div",
    { "data-dock-content": "" },
    h(SessionAppDockBody, {
      page: pages.find(({ kind }) => kind === "catalog")!,
      host: pages.find(({ id }) => id === host)!,
      active: true,
    }),
  );
}
const page = (id: string) => document.querySelector<HTMLElement>(`[data-workspace-page="${id}"]`);

beforeEach(() => {
  HTMLElement.prototype.getAnimations = () => [];
  setActiveStrings(en);
  shown = [];
  besides = null;
  tries = 0;
  turns = 0;
  drawnAt = [];
  slow = new Promise((resolve) => (ready = resolve));
  agentServer();
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as Partial<HTMLElement>).getAnimations;
  setActiveStrings(zh);
  localStorage.clear();
});

/** The conversation whose words the box with the keyboard holds, before its own is there. */
const typedFor = () => (document.activeElement as HTMLElement).dataset.nextMessage;

const mountPages = async () => {
  const router = await mountAgentApp(h("p"), {
    route: "/apps",
    at: "/chat/here",
    layers: [h(ThemeProvider, null, h(WorkspaceWindows, null, h(PageArea)))],
  });
  await waitFor(() => page("chat:here") !== null);
  return router;
};

it("leaves the page on screen before the new address is rendered", async () => {
  const router = await mountPages();
  const words = page("chat:here")!.querySelector("textarea")!;
  words.focus();
  const heard: string[] = [];
  const hear = (event: KeyboardEvent) => heard.push(event.key);
  window.addEventListener("keydown", hear);
  const press = (key: string) =>
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );

  await run(() => router.navigate("/chat/held"));
  expect(page("chat:here")!.dataset.pane).toBe("full");
  expect(page("chat:held")).toBeNull();
  expect(typedFor()).toBe("held");
  await run(() => words.focus());
  expect(typedFor()).toBe("held");
  await run(() => (document.activeElement as HTMLElement).blur());
  press("Escape");
  press("a");
  expect(heard).toEqual([]);
  // A field outside the pages keeps its keys.
  const field = document.body.appendChild(document.createElement("input"));
  field.focus();
  press("b");
  // So does a button, for the keys that press it: a letter there would be the page's.
  const button = document.body.appendChild(document.createElement("button"));
  button.focus();
  press(" ");
  press("c");
  expect(heard).toEqual(["b", " "]);
  field.remove();
  button.remove();

  await run(() => ready());
  expect(page("chat:held")!.dataset.pane).toBe("full");
  press("Escape");
  expect(heard).toEqual(["b", " ", "Escape"]);
  window.removeEventListener("keydown", hear);

  // The same conversation at another of its addresses is not left.
  const here = page("chat:held")!.querySelector("textarea")!;
  here.focus();
  await run(() => router.navigate("/chat/held?at=3"));
  expect(document.activeElement).toBe(here);
});

it("holds what is typed after an entry of a menu that led to another conversation", async () => {
  const router = await mountPages();
  const menu = document.body.appendChild(document.createElement("div"));
  menu.setAttribute("role", "menu");
  menu.dataset.slot = "dropdown-menu-content";
  const entry = menu.appendChild(document.createElement("button"));
  const open = () => {
    menu.dataset.open = "";
    delete menu.dataset.closed;
    entry.focus();
  };
  const close = () => {
    delete menu.dataset.open;
    menu.dataset.closed = "";
  };
  vi.spyOn(entry, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);

  // A page that comes by itself while a person looks through a menu.
  open();
  await run(() => router.navigate("/chat/held"));
  await settle();
  expect(document.activeElement).toBe(entry);
  await run(() => router.navigate(-1));

  // The menu closes in the step that asks for the page.
  open();
  let next: string | undefined;
  await run(() => {
    void router.navigate("/chat/held");
    close();
    // The menu gives the focus back to its button now, and the next letter may come.
    queueMicrotask(() => (next = typedFor()));
  });
  expect(next).toBe("held");
  expect(typedFor()).toBe("held");
  menu.remove();
});

it("holds nothing that is typed as a deletion leads to another conversation", async () => {
  const router = await mountPages();
  const words = page("chat:here")!.querySelector("textarea")!;
  words.focus();
  await run(() => router.navigate("/chat/held", { state: AFTER_DELETE }));
  await run(() => words.focus());
  expect(document.activeElement).toBe(document.body);
  // Its address is there now, and it is still being drawn.
  await run(() => router.navigate("/chat/slow", { state: AFTER_DELETE }));
  await waitFor(() => tries > 0);
  await run(() => words.focus());
  expect(document.activeElement).toBe(document.body);
  await run(() => router.navigate("/chat/held"));
  expect(typedFor()).toBe("held");
});

it("leaves the page on screen at the press, and never shows one that was pressed past", async () => {
  const router = await mountPages();
  const words = page("chat:here")!.querySelector("textarea")!;
  words.focus();

  await run(() => router.navigate("/chat/slow"));
  expect(page("chat:here")!.dataset.pane).toBe("full");
  expect(typedFor()).toBe("slow");
  // Words and an Enter wait in its box. They don't bring it at once: the Enter would come to a box
  // that has just handed its words over, and be lost.
  const box = document.activeElement as HTMLTextAreaElement;
  const before = tries;
  for (const key of ["a", "Enter"]) {
    await run(() =>
      box.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })),
    );
    expect(tries, key).toBe(before);
    expect(document.activeElement).toBe(box);
    if (key === "a") box.value = "a";
  }
  expect(box.value).toBe("");

  await run(() => router.navigate("/chat/next"));
  expect(page("chat:next")!.dataset.pane).toBe("full");
  expect(typedFor()).toBe("next");
  await run(() => ready());
  expect(page("chat:next")!.dataset.pane).toBe("full");
  expect(shown).toEqual(["chat:here", "chat:next"]);

  // Opened after all, it comes as any other.
  await run(() => router.navigate("/chat/slow"));
  expect(page("chat:slow")!.dataset.pane).toBe("full");
  expect(shown).toEqual(["chat:here", "chat:next", "chat:slow"]);
});
