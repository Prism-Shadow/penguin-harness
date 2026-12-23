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
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
          { "data-dock-content": "" },
          h(SessionAppDockBody, {
            key: docked.id,
            page: docked,
            host: chat,
            active: true,
          }),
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
/** How long a page leaving stays drawn (ms). */
const LEAVES = 232;
const fadeEnds = () => act(async () => void vi.advanceTimersByTime(LEAVES));

beforeEach(() => {
  panel = { left: 600, top: 40, width: 400, height: 700 };
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const box = this.closest("[data-dock-content]") ? panel : { ...panel, left: 0, top: 0 };
    return box as DOMRect;
  });
  // jsdom runs no transition: here the slot's fade is under way until `fadeEnds`.
  document.documentElement.style.cssText = `--duration-spring-effects-default: ${LEAVES}ms`;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  HTMLElement.prototype.getAnimations = () => [];
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.documentElement.style.cssText = "";
  delete (HTMLElement.prototype as Partial<HTMLElement>).getAnimations;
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
