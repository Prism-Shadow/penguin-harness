/** @vitest-environment jsdom */
/**
 * What a page has open over the window goes with it and comes back with it, words and all
 * (lib/page-slot.tsx and the kit's `PageOverlays`): a dialog hangs in the document's body, which
 * neither its page's box nor the `<Activity>` around the page hides. Meanwhile it holds back neither
 * Escape nor the shortcuts of the next page (kit-beside/escape.ts).
 */
import { createElement as h, useLayoutEffect } from "react";
import { afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { Dialog, DialogContent, DialogTitle } from "@prismshadow/penguin-kit";
import { hasEscLayers } from "@prismshadow/penguin-ui";
import { joinEscapeLayers } from "../src/kit-beside/escape";
import { PageSlot } from "../src/lib/page-slot";
import { usePageWorkspace } from "../src/lib/page-workspace-context";
import { ThemeProvider } from "../src/state/theme";
import { agentServer, mountAgentApp } from "./helpers/agent-app";
import { run, unmountAll, waitFor } from "./helpers/dom";
import { WorkspaceWindows } from "./helpers/workspace-windows";

/** At each commit that changed the page on screen: which it is, and which dialogs are seen. */
let commits: string[];

const seen = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="dialog-content"][data-open]')]
    .filter((popup) => popup.closest<HTMLElement>("[data-overlays]")?.style.display !== "none")
    .map((popup) => popup.querySelector("input")!.getAttribute("aria-label"));

function Page({ id }: { id: string }) {
  if (id !== "chat:here") return h("textarea");
  return h(
    Dialog,
    { defaultOpen: true },
    h(DialogContent, null, h(DialogTitle, null, id), h("input", { "aria-label": id })),
  );
}
function PageArea() {
  const { layout } = usePageWorkspace()!;
  const visible = layout.visible.join(" ");
  useLayoutEffect(() => {
    queueMicrotask(() => queueMicrotask(() => commits.push(`${visible} | ${seen().join(" ")}`)));
  }, [visible]);
  return h(
    "main",
    { "data-page-viewport": "" },
    layout.pages.map(({ id }) => h(PageSlot, { key: id, id, children: h(Page, { id }) })),
  );
}

beforeAll(joinEscapeLayers);
beforeEach(() => {
  HTMLElement.prototype.getAnimations = () => [];
  commits = [];
  agentServer();
});
afterEach(async () => {
  await unmountAll();
  delete (HTMLElement.prototype as Partial<HTMLElement>).getAnimations;
  localStorage.clear();
});

it("takes a page's dialog away with the page, and brings it back as it was", async () => {
  const router = await mountAgentApp(h("p"), {
    route: "/apps",
    at: "/chat/here",
    layers: [h(ThemeProvider, null, h(WorkspaceWindows, null, h(PageArea)))],
  });
  await waitFor(() => seen().length === 1);
  const field = document.querySelector<HTMLInputElement>('[aria-label="chat:here"]')!;
  field.focus();
  field.value = "Blue harbour";
  field.setSelectionRange(2, 6);

  await run(() => router.navigate("/chat/other"));
  expect(seen()).toEqual([]);
  await waitFor(() => !hasEscLayers());

  await run(() => router.navigate(-1));
  expect(seen()).toEqual(["chat:here"]);
  await waitFor(hasEscLayers);
  expect(document.activeElement).toBe(field);
  expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["Blue harbour", 2, 6]);
  // Never over the other page, in no commit.
  expect(new Set(commits)).toEqual(new Set(["chat:here | chat:here", "chat:other | "]));
});
