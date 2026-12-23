/** @vitest-environment jsdom */
/**
 * What a page has open over the window goes with it (lib/page-overlays.ts and the kit's
 * `PageOverlays`): a dialog hangs in the document's body, which neither its page's box nor the
 * `<Activity>` around the page hides.
 *
 * - While the next page is on its way, the dialog stands with the page it belongs to and takes
 *   nothing; it goes in the commit that shows the next page, and comes back with its own.
 * - No shortcut, no Escape and no autofocus of the new page is held up by it.
 * - Who looks for "the dialog" finds the one on the page in front, never the one that waits.
 * - A page that goes on running unseen (a Workbench app) takes its dialog with it too.
 * - A dialog a page asks the shell for goes with the page that asked, and closes when that page is
 *   closed.
 */
import { createElement as h, use, useLayoutEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Dialog, DialogContent, DialogTitle, PageOverlaysProvider } from "@prismshadow/penguin-kit";
import {
  focusFirstInvalid,
  inOpenDialog,
  kitLayerOpen,
  watchKitLayers,
} from "../src/lib/kit-layers";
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
let closePage: (id: string) => void;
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
  return ["chat:here", "chat:also", "tab:app"].includes(id)
    ? h(DialogOf, { title: id })
    : h("textarea");
}
function PageArea({ running = false }: { running?: boolean }) {
  const { layout } = usePageWorkspace()!;
  const [closed, setClosed] = useState("");
  closePage = setClosed;
  const visible = layout.visible.join(" ");
  useLayoutEffect(() => {
    queueMicrotask(() => queueMicrotask(() => commits.push(`${visible} | ${seen().join(" ")}`)));
  }, [visible]);
  return h(
    "main",
    { "data-page-viewport": "" },
    layout.pages
      .filter(({ id }) => id !== closed)
      .map(({ id }) =>
        h(PageSlot, { key: id, id, keepRunning: running, children: h(Page, { id }) }),
      ),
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
const mountPages = async (at: string, running = false) => {
  const router = await mountAgentApp(h("p"), {
    route: "/apps",
    at,
    layers: [
      h(ThemeProvider, null, h(WorkspaceWindows, null, h(PageArea, { running }), h(ShellDialog))),
    ],
  });
  await waitFor(() => document.querySelector("[data-workspace-page]") !== null);
  return router;
};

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

    await run(() => router.navigate(-1));
    expect(seen()).toEqual(["chat:here"]);
    expect(kitLayerOpen()).toBe(true);
    expect(document.activeElement).toBe(field);
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["Blue harbour", 2, 6]);
    // Never over the other page, in no commit.
    expect(new Set(commits)).toEqual(new Set(["chat:here | chat:here", "chat:slow | "]));
  });

  it("goes with a page that runs on unseen", async () => {
    const router = await mountPages("/chat/here", true);
    await waitFor(() => seen().length === 1);
    await run(() => router.navigate("/chat/there"));
    expect(seen()).toEqual([]);
    await run(() => router.navigate(-1));
    expect(seen()).toEqual(["chat:here"]);
  });

  it("is not the dialog that another page's own form looks in", async () => {
    const own = () => inOpenDialog('[data-slot="dialog-content"]')?.textContent;
    const router = await mountPages("/chat/here");
    await waitFor(() => seen().length === 1);
    await run(() => router.navigate("/chat/also"));
    // Both are open in the document, the waiting one first.
    expect(
      [...document.querySelectorAll('[data-slot="dialog-content"][data-open] input')].map((field) =>
        field.getAttribute("aria-label"),
      ),
    ).toEqual(["chat:here", "chat:also"]);
    expect(own()).toContain("chat:also");
    (document.activeElement as HTMLElement).blur();
    focusFirstInvalid();
    await waitFor(() => document.activeElement?.getAttribute("aria-label") === "chat:also");

    await run(() => router.navigate("/chat/there"));
    expect(own()).toBeUndefined();
    await run(() => router.navigate("/chat/here"));
    expect(own()).toContain("chat:here");
  });

  it("tells who watches the layers when it goes and comes", async () => {
    const router = await mountPages("/chat/here");
    await waitFor(() => seen().length === 1);
    const told: boolean[] = [];
    const stop = watchKitLayers(() => told.push(kitLayerOpen()));
    await run(() => router.navigate("/chat/there"));
    expect(told.at(-1)).toBe(false);
    await run(() => router.navigate(-1));
    expect(told.at(-1)).toBe(true);
    stop();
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

  it("closes with that page", async () => {
    const router = await mountPages("/chat/there");
    await run(() => askShell());
    await run(() => router.navigate("/chat/other"));
    await run(() => closePage("chat:there"));
    expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull();
    await run(() => closePage(""));
    await run(() => router.navigate("/chat/there"));
    expect(seen()).toEqual([]);
  });
});
