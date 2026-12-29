/** @vitest-environment jsdom */
/**
 * A conversation that is still being prepared (lib/page-workspace.tsx, lib/page-asked.ts), with the
 * page on screen standing until it is whole: what is typed meanwhile is held for the one that was
 * asked for, never for the one left or pressed past; after a deletion nothing is held, since it was
 * meant for the conversation that has gone.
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
import { run, unmountAll, waitFor } from "./helpers/dom";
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
