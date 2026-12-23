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
 * - A letter or an Enter typed into that box leaves the next page to be prepared in its own time.
 * - A navigation that ends where it began leaves nothing: the page there takes the keyboard again.
 *   When its row was pressed for that, what is typed before the address is back is held for it.
 * - Given App Center stands in the conversation's other panel, it takes a press again when the
 *   conversation is back on screen.
 * - App Center is drawn in pieces too, and the hand has its turn between them. In the panel of the
 *   conversation on screen it leaves nothing, and the message box keeps the keyboard.
 * - Given the next conversation is pressed meanwhile, then the one pressed past never comes on
 *   screen, and the next does not wait for it.
 */
import { createElement as h, use, useLayoutEffect } from "react";
import { useLocation } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { holdWords } from "@prismshadow/penguin-library-session/web/chat/type-ahead";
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

it("lets the page in the other panel take a press again when its conversation is back", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(600, 40, 400, 300),
  );
  const router = await mountPages();
  await run(() => router.navigate("/apps"));
  await waitFor(() => shown.at(-1) === "catalog");
  const { id } = document.querySelector<HTMLElement>('[data-pane="full"]')!;
  besides = "chat:here";
  await run(() => router.navigate("/chat/here"));
  const inPanel = document.getElementById(id)!;
  const words = inPanel.querySelector("textarea")!;
  const takesPress = async () => {
    let heard = false;
    words.onpointerdown = () => (heard = true);
    await run(() => words.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    await run(() => words.focus());
    return heard && document.activeElement === words;
  };
  expect(inPanel.dataset.pane).toBeDefined();
  expect(await takesPress()).toBe(true);

  await run(() => router.navigate("/chat/there"));
  expect(inPanel.dataset.pane).toBeUndefined();
  await run(() => router.navigate("/chat/here"));
  expect(inPanel.dataset.pane).toBeDefined();
  expect(await takesPress()).toBe(true);
});

it("gives a page the keyboard back when a navigation ends where it began", async () => {
  const router = await mountPages();
  const words = page("chat:here")!.querySelector("textarea")!;
  const takesWords = async () => {
    await run(() => words.blur());
    await run(() => words.focus());
    return document.activeElement === words;
  };
  expect(await takesWords()).toBe(true);

  // Back, before the address was rendered.
  await run(() => router.navigate("/chat/held"));
  expect(await takesWords()).toBe(false);
  await run(() => router.navigate(-1));
  expect(await takesWords()).toBe(true);

  // Back twice at once, from an address that was never rendered either.
  await run(() => router.navigate("/chat/here?at=2"));
  await run(() => router.navigate("/chat/held"));
  await run(() => {
    void router.navigate(-1);
    void router.navigate(-1);
  });
  expect(router.state.location.search).toBe("");
  expect(await takesWords()).toBe(true);

  // The address that is on screen, pressed again.
  await run(() => router.navigate("/chat/here"));
  expect(await takesWords()).toBe(true);

  // Pressed again while another is on its way: words typed before the address is back are held.
  await run(() => router.navigate("/chat/held"));
  holdWords("here");
  expect(typedFor()).toBe("here");
  await run(() => router.navigate("/chat/here"));
  expect(typedFor()).toBe("here");
  // It is the one that is addressed again, and has a box of its own.
  await run(() => words.focus());
  holdWords("here");
  expect(document.activeElement).toBe(words);

  // Held back by a question about unsaved words. The row pressed for it had begun to hold what is
  // typed; that is over, too.
  router.getBlocker("unsaved", () => true);
  await run(() => words.focus());
  holdWords("held");
  expect(typedFor()).toBe("held");
  await run(() => router.navigate("/chat/held"));
  expect(router.state.location.pathname).toBe("/chat/here");
  expect(document.activeElement).toBe(document.body);
  expect(await takesWords()).toBe(true);
  router.deleteBlocker("unsaved");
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

it("draws App Center in pieces, with the conversation on screen until it is whole", async () => {
  const router = await mountPages();
  const others = setInterval(() => (turns += 1));
  // `act` draws everything in one go.
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  try {
    await router.navigate("/apps");
    await vi.waitFor(() => expect(shown).toEqual(["chat:here", "catalog"]), 10_000);
  } finally {
    clearInterval(others);
    vi.unstubAllGlobals();
  }
  expect(new Set(drawnAt.slice(0, CARDS)).size).toBeGreaterThan(1);
});

it("leaves the keyboard in the message box when App Center opens in the conversation's panel", async () => {
  const router = await mountPages();
  const words = page("chat:here")!.querySelector("textarea")!;
  words.focus();
  let left = 0;
  words.addEventListener("blur", () => (left += 1));
  await run(() => router.navigate("/apps?beside=here&fromCatalog=1"));
  expect(page("catalog")).not.toBeNull();
  expect(document.activeElement).toBe(words);
  expect(left).toBe(0);
});
