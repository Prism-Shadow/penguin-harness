/**
 * @vitest-environment jsdom
 *
 * Where a page's slot is while it leaves (lib/page-slot.tsx). A page docked beside a conversation
 * stands over the panel's body; when it leaves, that body is already another page's.
 *
 * Given App Center in the right panel,
 * When an app opened there takes its place, or the panel is put away,
 * Then App Center fades out where it stood and in its size, also while the window is resized, and
 * a page that comes back in full meanwhile fills the page area at once.
 *
 * Given a conversation beside an app that is being worked in,
 * When the edge between them is pressed to size them,
 * Then the app stays the page at work; a press in the conversation makes that the one.
 *
 * Given an app in one panel of a conversation, and App Center in the other,
 * When App Center is being prepared to be the page at work,
 * Then the app takes a press and the keyboard all the while; for another conversation it is left,
 * and takes neither.
 *
 * Given App Center in the bottom panel,
 * When the panel grows or shrinks by its transition,
 * Then App Center is at the panel's body in every frame of it.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { askForPages } from "../src/lib/page-asked";
import type { OpenPage, PageLayout } from "../src/lib/page-layout";
import { PageSlot } from "../src/lib/page-slot";
import { PageWorkspaceContext, type Workspace } from "../src/lib/page-workspace-context";
import { SessionAppDockBody, slotDomId } from "../src/lib/session-app-dock";
import { mount, unmountAll } from "./helpers/dom";

const chat: OpenPage = { id: "chat:1", kind: "session", title: "Notes", path: "/chat/1" };
const apps: OpenPage = {
  id: "apps",
  kind: "catalog",
  title: "Apps",
  path: "/apps",
  catalogDock: true,
};
const board: OpenPage = {
  id: "app:board",
  kind: "window",
  title: "Board",
  path: "/app/p/a/board/main",
  catalogDock: true,
};
const pages = [chat, apps, board];

/** The panel's body, as the browser would measure it in the page area. */
let panel = { left: 600, top: 40, width: 400, height: 700 };
const resizeWindow = (next: typeof panel) =>
  act(async () => {
    panel = next;
    window.dispatchEvent(new Event("resize"));
  });

/** The page area with `docked` in the panel beside the conversation, or `full` alone. */
const worksIn = vi.fn();
const area = (docked: OpenPage | null, full: OpenPage = chat) => {
  const visible = docked ? [chat.id, docked.id] : [full.id];
  const layout: PageLayout = {
    pages,
    visible,
    focus: visible.at(-1)!,
    recent: visible,
    minimized: [],
  };
  const current = docked ? chat : full;
  const workspace = { layout, current, focus: worksIn } as unknown as Workspace;
  return h(
    PageWorkspaceContext.Provider,
    { value: workspace },
    h(
      "main",
      { "data-page-viewport": "" },
      ...pages.map((page) => h(PageSlot, { key: page.id, id: page.id, children: page.title })),
      docked &&
        h(
          "div",
          { "data-slot": "dock" },
          h(
            "div",
            { "data-dock-content": "" },
            h(SessionAppDockBody, {
              key: docked.id,
              page: docked,
              host: chat,
              active: true,
            }),
          ),
        ),
    ),
  );
};

const slot = (page: OpenPage) => document.getElementById(slotDomId(page.id))!;
const place = (page: OpenPage) => {
  const { left, top, width, height } = slot(page).style;
  return { left, top, width, height };
};
const px = ({ left, top, width, height }: typeof panel) => ({
  left: `${left}px`,
  top: `${top}px`,
  width: `${width}px`,
  height: `${height}px`,
});
const FILLS = { left: "", top: "", width: "", height: "" };
/** What leaves is drawn for one beat of the spring that brings the next one in. */
const BEAT = 232;
const fadeEnds = () => act(async () => void vi.advanceTimersByTime(BEAT));

beforeEach(() => {
  panel = { left: 600, top: 40, width: 400, height: 700 };
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const box = this.closest("[data-dock-content]") ? panel : { ...panel, left: 0, top: 0 };
    return box as DOMRect;
  });
  document.documentElement.style.setProperty("--duration-spring-effects-default", `${BEAT}ms`);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.style.cssText = "";
});

it("leaves the panel where it stood when an app takes its place there", async () => {
  const { rerender } = await mount(area(apps));
  const { zIndex } = slot(apps).style;
  expect(place(apps)).toEqual(px(panel));

  await rerender(area(board));
  expect(slot(apps).dataset["pane"]).toBeUndefined();
  expect(place(apps)).toEqual(px(panel));
  expect(slot(apps).style.zIndex).toBe(zIndex);
  expect(place(board)).toEqual(px(panel));

  await fadeEnds();
  expect(place(apps)).toEqual(FILLS);
});

it("leaves where it stood when the panel is put away", async () => {
  const { rerender } = await mount(area(apps));
  await rerender(area(null));
  expect(place(apps)).toEqual(px(panel));
});

it("keeps its place while the window is resized under its fade", async () => {
  const { rerender } = await mount(area(apps));
  const before = px(panel);
  await rerender(area(board));
  await resizeWindow({ left: 500, top: 40, width: 300, height: 600 });
  expect(place(apps)).toEqual(before);
  expect(place(board)).toEqual(px(panel));
});

it("fills the page area at once when it comes back in full before its fade has ended", async () => {
  const { rerender } = await mount(area(apps));
  await rerender(area(board));
  await rerender(area(null, apps));
  expect(slot(apps).dataset["pane"]).toBe("full");
  expect(place(apps)).toEqual(FILLS);
});

it("keeps the page at work when the edge between two is pressed", async () => {
  await mount(area(board));
  const edge = document.createElement("div");
  edge.setAttribute("role", "separator");
  edge.tabIndex = 0;
  slot(chat).append(edge);
  worksIn.mockClear();
  edge.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  edge.focus();
  expect(worksIn).not.toHaveBeenCalled();
  slot(chat).dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(worksIn).toHaveBeenCalledWith(chat);
});

it("takes a press while the page in the other panel is prepared to be the one at work", async () => {
  await mount(area(board));
  const box = document.createElement("input");
  slot(board).append(box);
  const takes = async (visible: string[]) => {
    const asked = { pages, visible, focus: visible.at(-1)!, recent: [], minimized: [] };
    await act(async () => askForPages(asked));
    const press = new Event("mousedown", { bubbles: true, cancelable: true });
    box.dispatchEvent(press);
    box.focus();
    const held = document.activeElement === box;
    box.blur();
    await act(async () => askForPages(null));
    return { press: !press.defaultPrevented, keyboard: held };
  };
  expect(await takes([chat.id, apps.id])).toEqual({ press: true, keyboard: true });
  expect(await takes(["chat:2"])).toEqual({ press: false, keyboard: false });
});

it("goes with the panel in every frame of its transition", async () => {
  let frame: FrameRequestCallback | undefined;
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => ((frame = run), 1));
  vi.stubGlobal("cancelAnimationFrame", () => (frame = undefined));
  await mount(area(apps));
  const dock = document.querySelector<HTMLElement>('[data-slot="dock"]')!;
  let growing = true;
  dock.getAnimations = () =>
    growing ? [{ transitionProperty: "height" } as unknown as Animation] : [];

  await act(async () => void dock.dispatchEvent(new Event("transitionrun")));
  for (const top of [30, 12, 0]) {
    panel = { ...panel, top };
    growing = top > 0;
    await act(async () => frame!(0));
    expect(place(apps)).toEqual(px(panel));
  }
  // Arrived: nothing is read any more until the panel moves again.
  expect(frame).toBeUndefined();
});
