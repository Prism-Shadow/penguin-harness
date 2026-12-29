/** @vitest-environment jsdom */
/**
 * What a page has open over the window goes with it and comes back with it, words and all
 * (lib/page-overlays.ts and the kit's `PageOverlays`): a dialog hangs in the document's body, which
 * neither its page's box nor the `<Activity>` around the page hides. Meanwhile it holds back neither
 * Escape nor the shortcuts of the next page (kit-beside/escape.ts). A dialog a page asks the shell for
 * goes with the page that asked.
 */
import { createElement as h, use, useLayoutEffect, useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Dialog, DialogContent, DialogTitle, PageOverlaysProvider } from "@prismshadow/penguin-kit";
import { hasEscLayers } from "@prismshadow/penguin-ui";
import { joinEscapeLayers } from "../src/kit-beside/escape";
import { kitLayerOpen } from "../src/lib/kit-layers";
import { useAskingPage } from "../src/lib/page-overlays";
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
let askShell: () => void;
/** At each commit that changed the page on screen: which it is, and which dialogs are seen. */
let commits: string[];

const seen = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="dialog-content"][data-open]')]
    .filter((popup) => popup.closest<HTMLElement>("[data-overlays]")?.style.display !== "none")
    .map((popup) => popup.textContent!.replace("Close", ""));

function DialogOf({ title, onClose }: { title: string; onClose?: () => void }) {
  const [open, setOpen] = useState(true);
  return h(
    Dialog,
    { open, onOpenChange: (next: boolean) => (next ? undefined : (onClose ?? setOpen)(false)) },
    h(
      DialogContent,
      null,
      h(DialogTitle, null, title),
      h("input", { "aria-label": title, "aria-invalid": true }),
    ),
  );
}
function Page({ id }: { id: string }) {
  if (id === "chat:slow") use(slow);
  return id === "chat:here" ? h(DialogOf, { title: id }) : h("textarea");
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
/** The shell's own part: a dialog that a page asks for. */
function ShellDialog() {
  const [asked, setAsked] = useState(false);
  const [page, ask] = useAskingPage(() => setAsked(false));
  askShell = () => {
    ask();
    setAsked(true);
  };
  return h(
    PageOverlaysProvider,
    { value: page },
    asked && h(DialogOf, { title: "Default models", onClose: () => setAsked(false) }),
  );
}
const mountPages = async (at: string) => {
  const router = await mountAgentApp(h("p"), {
    route: "/apps",
    at,
    layers: [h(ThemeProvider, null, h(WorkspaceWindows, null, h(PageArea), h(ShellDialog)))],
  });
  await waitFor(() => document.querySelector("[data-workspace-page]") !== null);
  return router;
};

beforeAll(joinEscapeLayers);
beforeEach(() => {
  HTMLElement.prototype.getAnimations = () => [];
  setActiveStrings(en);
  commits = [];
  slow = new Promise((resolve) => (ready = resolve));
  agentServer();
});
afterEach(async () => {
  await unmountAll();
  delete (HTMLElement.prototype as Partial<HTMLElement>).getAnimations;
  setActiveStrings(zh);
  localStorage.clear();
});

describe("a dialog of a page", () => {
  it("stands with its page until the next one is there, then goes, and comes back", async () => {
    const router = await mountPages("/chat/here");
    await waitFor(() => seen().length === 1);
    expect(kitLayerOpen()).toBe(true);
    const field = document.querySelector<HTMLInputElement>('[aria-label="chat:here"]')!;
    field.focus();
    field.value = "Blue harbour";
    field.setSelectionRange(2, 6);

    await run(() => router.navigate("/chat/slow"));
    expect(seen()).toEqual(["chat:here"]);
    expect(field.closest("[data-overlays]")!.hasAttribute("inert")).toBe(true);
    expect(document.activeElement).not.toBe(field);
    expect(kitLayerOpen()).toBe(false);

    await run(() => ready());
    expect(seen()).toEqual([]);
    expect(kitLayerOpen()).toBe(false);
    await waitFor(() => !hasEscLayers());

    await run(() => router.navigate(-1));
    expect(seen()).toEqual(["chat:here"]);
    expect(kitLayerOpen()).toBe(true);
    expect(document.activeElement).toBe(field);
    await waitFor(hasEscLayers);
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["Blue harbour", 2, 6]);
    // Never over the other page, in no commit.
    expect(new Set(commits)).toEqual(new Set(["chat:here | chat:here", "chat:slow | "]));
  });
});

describe("a dialog a page asks the shell for", () => {
  it("goes and comes back with the page that asked, and with no other", async () => {
    const router = await mountPages("/chat/there");
    await run(() => askShell());
    expect(seen()).toEqual(["Default models"]);
    await run(() => router.navigate("/chat/other"));
    expect(seen()).toEqual([]);
    await run(() => router.navigate(-1));
    expect(seen()).toEqual(["Default models"]);
    // Asked for again elsewhere, it is that page's.
    await run(() => router.navigate("/chat/other"));
    await run(() => askShell());
    expect(seen()).toEqual(["Default models"]);
    await run(() => router.navigate(-1));
    expect(seen()).toEqual([]);
  });
});
