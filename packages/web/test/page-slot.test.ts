// @vitest-environment jsdom
/**
 * A page left for a conversation that is still being prepared (lib/page-slot.tsx, page-asked.ts): it
 * stands as it was, but takes no press and no keyboard, so nothing typed or sent goes to the
 * conversation that is being left. The page beside it, which stays, goes on.
 */
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { endTyping } from "@prismshadow/penguin-library-session/web/chat/type-ahead";
import { askForPages } from "../src/lib/page-asked";
import { usePageArrival } from "../src/lib/page-focus";
import type { OpenPage } from "../src/lib/page-layout";
import { PageSlot } from "../src/lib/page-slot";
import { PageWorkspaceContext, type Workspace } from "../src/lib/page-workspace-context";

// The dock the docked app is drawn in: jsdom lays nothing out.
vi.mock("../src/lib/session-app-dock", async (original) => ({
  ...(await original<typeof import("../src/lib/session-app-dock")>()),
  useDockBounds: (id: string) =>
    id === "app:x" ? { left: 600, top: 0, width: 400, height: 700 } : null,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const a: OpenPage = { id: "chat:a", kind: "session", title: "A", path: "/chat/a" };
const b: OpenPage = { id: "chat:b", kind: "session", title: "B", path: "/chat/b" };
const agents: OpenPage = { id: "agents", kind: "system", title: "Agents", path: "/agents" };
const app: OpenPage = {
  id: "app:x",
  kind: "window",
  title: "X",
  path: "/session-tools/x?session=a",
};
const pages = [a, b, agents, app];

let host: HTMLDivElement;
let root: Root;

/** The page area showing `current` with `dock` docked beside it. */
function show(current: OpenPage, dock: OpenPage) {
  const workspace = {
    layout: { pages, visible: [current.id, dock.id], focus: current.id },
    current,
    focus: vi.fn(),
  } as unknown as Workspace;
  act(() =>
    root.render(
      h(
        PageWorkspaceContext.Provider,
        { value: workspace },
        h(
          "main",
          null,
          [current, dock].map((page) =>
            h(PageSlot, { key: page.id, id: page.id, children: h(Reads, { id: page.id }) }),
          ),
        ),
      ),
    ),
  );
}
/** How often each page has come to the front. */
const arrivals: Record<string, number> = {};
function Reads({ id }: { id: string }) {
  arrivals[id] = usePageArrival();
  return h("textarea");
}
const slot = (page: OpenPage) =>
  host.querySelector<HTMLElement>(`[data-workspace-page="${page.id}"]`);
const classes = (page: OpenPage) => slot(page)!.className.split(/\s+/);

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.useFakeTimers();
  Object.assign(HTMLElement.prototype, {
    getAnimations: () => [],
    animate: () => ({ finished: new Promise<void>(() => {}) }),
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const name of ["getAnimations", "animate"])
    delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
});

describe("PageSlot", () => {
  it("takes nothing more on a page left for a conversation still being prepared", () => {
    show(a, app);
    const words = slot(a)!.querySelector("textarea")!;
    words.focus();
    const ask = (visible: string[] | null) =>
      act(() =>
        askForPages(visible && { pages, visible, focus: visible[0]!, recent: [], minimized: [] }),
      );
    const before = arrivals[a.id]!;
    ask([b.id, app.id]);
    expect(arrivals[a.id]).toBe(before);
    expect(document.activeElement).toBe(document.body);
    // The search panel closes, and gives the keyboard back to where it was: from there it goes to
    // the box that holds what is typed for the other one.
    act(() => words.focus());
    const { nextMessage } = (document.activeElement as HTMLElement).dataset;
    expect(b.id).toBe(`chat:${nextMessage}`);
    let pressed = 0;
    words.addEventListener("click", () => (pressed += 1));
    act(() => words.click());
    expect(pressed).toBe(0);
    expect(slot(a)!.dataset.pane).toBe("left");
    expect(classes(a)).not.toContain("opacity-0");
    const beside = slot(app)!.querySelector("textarea")!;
    act(() => beside.focus());
    expect(document.activeElement).toBe(beside);
    // Pressed again before the other was there: it has come back, and its message box hears it.
    ask([a.id, app.id]);
    act(() => words.focus());
    expect(document.activeElement).toBe(words);
    expect(arrivals[a.id]).toBe(before + 1);
    ask(null);
    expect(arrivals[a.id]).toBe(before + 1);
    endTyping(() => true);
  });
});
