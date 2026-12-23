/** @vitest-environment jsdom */
/**
 * A conversation that is still being prepared (lib/page-workspace.tsx, lib/page-asked.ts), with the
 * page on screen standing until it is whole.
 *
 * - The page on screen is left from the press on: it holds no keyboard.
 * - Given the next conversation is pressed meanwhile, then the one pressed past never comes on
 *   screen, and the next does not wait for it.
 */
import { createElement as h, use, useLayoutEffect } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { PageSlot } from "../src/lib/page-slot";
import { usePageWorkspace } from "../src/lib/page-workspace-context";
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

function Words({ id }: { id: string }) {
  if (id === "chat:slow") use(slow);
  return h("textarea");
}
function PageArea() {
  const { layout } = usePageWorkspace()!;
  const visible = layout.visible.join(" ");
  useLayoutEffect(() => void shown.push(visible), [visible]);
  return h(
    "main",
    { "data-page-viewport": "" },
    layout.pages.map(({ id }) => h(PageSlot, { key: id, id, children: h(Words, { id }) })),
  );
}
const page = (id: string) => document.querySelector<HTMLElement>(`[data-workspace-page="${id}"]`);

beforeEach(() => {
  HTMLElement.prototype.getAnimations = () => [];
  setActiveStrings(en);
  shown = [];
  slow = new Promise((resolve) => (ready = resolve));
  agentServer();
});
afterEach(async () => {
  await unmountAll();
  delete (HTMLElement.prototype as Partial<HTMLElement>).getAnimations;
  setActiveStrings(zh);
  localStorage.clear();
});

it("leaves the page on screen at the press, and never shows one that was pressed past", async () => {
  const router = await mountAgentApp(h("p"), {
    route: "/apps",
    at: "/chat/here",
    layers: [h(ThemeProvider, null, h(WorkspaceWindows, null, h(PageArea)))],
  });
  await waitFor(() => page("chat:here") !== null);
  const words = page("chat:here")!.querySelector("textarea")!;
  words.focus();

  await run(() => router.navigate("/chat/slow"));
  expect(page("chat:here")!.dataset.pane).toBe("full");
  expect(document.activeElement).toBe(document.body);

  await run(() => router.navigate("/chat/next"));
  expect(page("chat:next")!.dataset.pane).toBe("full");
  await run(() => ready());
  expect(page("chat:next")!.dataset.pane).toBe("full");
  expect(shown).toEqual(["chat:here", "chat:next"]);

  // Opened after all, it comes as any other.
  await run(() => router.navigate("/chat/slow"));
  expect(page("chat:slow")!.dataset.pane).toBe("full");
  expect(shown).toEqual(["chat:here", "chat:next", "chat:slow"]);
});
