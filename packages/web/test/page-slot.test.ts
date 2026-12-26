// @vitest-environment jsdom
/**
 * PageSlot (lib/page-slot.tsx) as what is on screen changes:
 * - Both fades start together: no entrance waits, and what leaves goes on the short
 *   effects.through, inert, under what arrives. Under the mark of a change of page
 *   (page-switch.ts) neither fades.
 * - What leaves stays drawn until what arrives has faded in, then hides; a page that stands in for
 *   the arriving one stays for as long as it does.
 * - An app docked beside a conversation leaves from its dock's box, never from the whole page.
 * - The page leaving still reads the workspace it was last shown in, so a conversation keeps its dock
 *   under its fade; once hidden it reads the one on screen.
 * - A page left for a conversation that is still being prepared stands as it was, but takes no press
 *   and no keyboard (page-asked.ts); the page beside it that stays goes on.
 * - A slot dropped in a change of page leaves no copy. One dropped beside a page that stays (an
 *   app closed in its dock) is put back to fade out where it stood.
 * - A press on the edge between two pages, to size them, leaves the one at work as it is; a press in
 *   the other makes that the one.
 */
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { layer } from "@prismshadow/penguin-kit/themes";
import { endTyping } from "@prismshadow/penguin-library-session/web/chat/type-ahead";
import { askForPages } from "../src/lib/page-asked";
import { usePageArrival } from "../src/lib/page-focus";
import type { OpenPage } from "../src/lib/page-layout";
import { PageSlot } from "../src/lib/page-slot";
import {
  PageWorkspaceContext,
  usePageWorkspace,
  type Workspace,
} from "../src/lib/page-workspace-context";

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

const worksIn = vi.fn();
/** The page area showing `current` (with `dock` docked beside it), a slot for each of `mounted`. */
function show(
  current: OpenPage,
  mounted: OpenPage[],
  { dock, pageSwitch }: { dock?: OpenPage; pageSwitch?: "conversation" | "page" } = {},
) {
  const workspace = {
    layout: { pages, visible: [current.id, ...(dock ? [dock.id] : [])], focus: current.id },
    current,
    focus: worksIn,
  } as unknown as Workspace;
  act(() =>
    root.render(
      h(
        PageWorkspaceContext.Provider,
        { value: workspace },
        h(
          "main",
          { "data-page-switch": pageSwitch },
          mounted.map((page) =>
            h(PageSlot, { key: page.id, id: page.id, children: h(Reads, { id: page.id }) }),
          ),
        ),
      ),
    ),
  );
}
/** The pages on screen in the workspace, as each page last read it. */
const reads: Record<string, string> = {};
/** How often each page has come to the front. */
const arrivals: Record<string, number> = {};
function Reads({ id }: { id: string }) {
  arrivals[id] = usePageArrival();
  reads[id] = usePageWorkspace()!.layout.visible.join(" ");
  return h("textarea");
}
const slot = (page: OpenPage) =>
  host.querySelector<HTMLElement>(`[data-workspace-page="${page.id}"]`);
const classes = (page: OpenPage) => slot(page)!.className.split(/\s+/);

beforeEach(() => {
  document.documentElement.style.cssText =
    "--duration-spring-effects-through: 51ms; --duration-spring-effects-default: 232ms";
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
  document.documentElement.style.cssText = "";
});

const through = "duration-(--duration-spring-effects-through)!";
const atOnce = "in-data-page-switch:transition-none!";

describe("PageSlot", () => {
  it("starts both fades at once, what leaves on the short exit and underneath", () => {
    show(a, [a, agents]);
    show(agents, [a, agents]);
    expect(slot(agents)!.className).not.toMatch(/delay-/);
    expect(classes(agents)).not.toContain("opacity-0");
    expect(slot(agents)!.hasAttribute("inert")).toBe(false);
    expect(classes(a)).toEqual(expect.arrayContaining(["opacity-0", through, atOnce]));
    expect(classes(agents)).toContain(atOnce);
    expect(slot(a)!.hasAttribute("inert")).toBe(true);
    expect(slot(a)!.style.zIndex).toBe(layer("behind"));
    expect(slot(agents)!.style.zIndex).toBe("");
  });

  it("takes nothing more on a page left for a conversation still being prepared", () => {
    show(a, [a, app], { dock: app });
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

  it("hides the page that left once the arriving one has faded in", () => {
    show(a, [a, agents]);
    show(agents, [a, agents]);
    act(() => void vi.advanceTimersByTime(231));
    expect(classes(a)).not.toContain("invisible");
    act(() => void vi.advanceTimersByTime(1));
    expect(classes(a)).toContain("invisible");
  });

  it("keeps the page that left drawn for as long as it stands in for the next", () => {
    show(a, [a, b]);
    show(b, [a, b], { pageSwitch: "conversation" });
    slot(a)!.dataset.stands = "";
    act(() => void vi.advanceTimersByTime(900));
    expect(classes(a)).not.toContain("invisible");
    delete slot(a)!.dataset.stands;
    act(() => void vi.advanceTimersByTime(232));
    expect(classes(a)).toContain("invisible");
  });

  it("keeps a docked app in its dock's box while it leaves", () => {
    show(a, [a, b, app], { dock: app });
    const box = ["left", "top", "width", "height"].map((side) =>
      slot(app)!.style.getPropertyValue(side),
    );
    expect(box).toEqual(["600px", "0px", "400px", "700px"]);
    show(b, [a, b, app], { pageSwitch: "conversation" });
    expect(slot(app)!.hasAttribute("inert")).toBe(true);
    expect(
      ["left", "top", "width", "height"].map((side) => slot(app)!.style.getPropertyValue(side)),
    ).toEqual(box);
    // Once hidden it is an ordinary page again.
    act(() => void vi.advanceTimersByTime(232));
    expect(slot(app)!.style.width).toBe("");
  });

  it("keeps a page in the workspace it was last shown in while it leaves", () => {
    show(a, [a, agents, app], { dock: app });
    show(agents, [a, agents, app]);
    expect(reads[agents.id]).toBe("agents");
    expect(reads[a.id]).toBe("chat:a app:x");
    act(() => void vi.advanceTimersByTime(232));
    expect(reads[a.id]).toBe("agents");
  });

  it("leaves no copy of a conversation, or the app beside it, dropped for another one", async () => {
    show(a, [a, b, app], { dock: app });
    show(b, [b], { pageSwitch: "conversation" });
    await act(async () => {});
    expect(slot(a)).toBeNull();
    expect(slot(app)).toBeNull();
  });

  it("leaves no copy of any other page dropped as the next one takes its place", async () => {
    show(agents, [agents, a]);
    show(a, [a], { pageSwitch: "page" });
    await act(async () => {});
    expect(slot(agents)).toBeNull();
  });

  it("fades out an app dropped from the dock of a conversation that stays", async () => {
    show(a, [a, app], { dock: app });
    // A stand-in stays clear for its first beat; this one has been there longer.
    act(() => void vi.advanceTimersByTime(232));
    show(a, [a]);
    await act(async () => {});
    expect(slot(app)!.style.position).toBe("fixed");
  });

  it("keeps the page at work when the edge between two is pressed", () => {
    show(a, [a, app], { dock: app });
    const edge = document.createElement("div");
    edge.setAttribute("role", "separator");
    edge.tabIndex = 0;
    slot(app)!.append(edge);
    worksIn.mockClear();
    edge.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    edge.focus();
    expect(worksIn).not.toHaveBeenCalled();
    slot(app)!.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(worksIn).toHaveBeenCalledWith(app);
  });
});
