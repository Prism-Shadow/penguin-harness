// @vitest-environment jsdom
/**
 * PageSlot (lib/page-slot.tsx) as the page on screen changes:
 * - The page coming on screen enters on the fade-through's classes (it waits, then fades in); the
 *   page leaving goes transparent on effects.fast, inert, marked as leaving.
 * - A conversation giving way to another conversation is cut: no duration, and no leaving copy
 *   when its slot is dropped, even in the very change that replaces it.
 * - Any other page dropped while on screen is put back to fade out where it stood.
 * - A page leaving ends the fade of one that began leaving before it.
 */
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenPage } from "../src/lib/page-layout";
import { PageSlot } from "../src/lib/page-slot";
import { PageWorkspaceContext, type Workspace } from "../src/lib/page-workspace-context";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const a: OpenPage = { id: "chat:a", kind: "session", title: "A", path: "/chat/a" };
const b: OpenPage = { id: "chat:b", kind: "session", title: "B", path: "/chat/b" };
const agents: OpenPage = { id: "agents", kind: "system", title: "Agents", path: "/agents" };
const pages = [a, b, agents];

let host: HTMLDivElement;
let root: Root;

/** The page area showing `current`, with a slot for each page in `mounted`. */
function show(current: OpenPage, mounted: OpenPage[], pageSwitch?: "conversation") {
  const workspace = {
    layout: { pages, visible: [current.id], focus: current.id },
    current,
    focus() {},
  } as unknown as Workspace;
  act(() =>
    root.render(
      h(
        PageWorkspaceContext.Provider,
        { value: workspace },
        h(
          "main",
          { "data-page-switch": pageSwitch },
          mounted.map((page) => h(PageSlot, { key: page.id, id: page.id, children: page.title })),
        ),
      ),
    ),
  );
}
const slot = (page: OpenPage) =>
  host.querySelector<HTMLElement>(`[data-workspace-page="${page.id}"]`);
const classes = (page: OpenPage) => slot(page)!.className.split(/\s+/);

beforeEach(() => {
  document.documentElement.style.cssText =
    "--duration-spring-effects-fast: 153ms; --duration-spring-effects-default: 230ms";
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  // A leaving slot lingers while its fade runs: a host with transitions, none of them finished.
  vi.stubGlobal("CSSTransition", class {});
  vi.stubGlobal("requestAnimationFrame", () => 1);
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
  for (const name of ["getAnimations", "animate"])
    delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
  document.documentElement.style.cssText = "";
});

describe("PageSlot", () => {
  it("fades one page out and the next in after its wait", () => {
    show(a, [a, agents]);
    show(agents, [a, agents]);
    expect(classes(agents)).toContain("delay-(--delay-fade-through)");
    expect(classes(agents)).not.toContain("opacity-0");
    expect(slot(agents)!.hasAttribute("inert")).toBe(false);
    expect(classes(a)).toContain("opacity-0");
    expect(classes(a)).toContain("duration-(--duration-spring-effects-fast)");
    expect(classes(a)).not.toContain("invisible");
    expect(slot(a)!.hasAttribute("inert")).toBe(true);
    expect(slot(a)!.hasAttribute("data-leaving")).toBe(true);
    expect(slot(agents)!.hasAttribute("data-leaving")).toBe(false);
  });

  it("cuts a conversation that gives way to another", () => {
    show(a, [a, b]);
    show(b, [a, b], "conversation");
    expect(classes(a)).toContain("duration-0");
    expect(classes(a)).toContain("opacity-0");
    expect(classes(a)).not.toContain("duration-(--duration-spring-effects-fast)");
  });

  it("leaves no copy of a conversation dropped for another one", async () => {
    show(a, [a, b]);
    show(b, [b], "conversation");
    await act(async () => {});
    expect(slot(a)).toBeNull();
  });

  it("fades out any other page dropped while on screen", async () => {
    show(agents, [agents, a]);
    show(a, [a]);
    await act(async () => {});
    expect(slot(agents)!.style.position).toBe("fixed");
    expect(slot(agents)!.hasAttribute("data-leaving")).toBe(true);
  });

  it("ends the fade of a page that began leaving before it", () => {
    const finish = vi.fn();
    show(agents, [agents, a]);
    show(a, [agents, a]);
    slot(agents)!.getAnimations = () => [{ currentTime: 60, finish }] as unknown as Animation[];
    show(b, [agents, a, b], "conversation");
    expect(finish).toHaveBeenCalledTimes(1);
  });
});
