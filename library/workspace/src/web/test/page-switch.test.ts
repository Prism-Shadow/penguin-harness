// @vitest-environment jsdom
/**
 * The switch of conversation, which the page area marks for the slots to time (page-workspace/
 * page-switch.ts), and the composer that stays through a first send (composer-hold.ts), through a
 * real router:
 * - One conversation giving way to another marks the area "conversation" until the new page has
 *   faded in, and no longer: a later close is not part of it. The mark is on before any page's
 *   layout effect runs, since one that measures starts the slots' transitions.
 * - A conversation with an app docked beside it gives way as a conversation, the app focused or not.
 * - No other change has the mark: not New chat becoming the conversation it created (the route is
 *   replaced), though opening another conversation from New chat has it.
 * - After a first send there is a composer at full strength in every frame: a still picture of New
 *   chat's, inert, with its typed text, until the conversation draws its own; then only that one.
 * - A conversation that never draws one, or another change of page, lets the picture go.
 */
import { act, createElement as h, useLayoutEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenPage } from "@prismshadow/penguin-web/internal";
import { pageOnScreen, pageSwitch, usePageSwitch } from "../page-workspace/page-switch";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let go: NavigateFunction;
/** Whether the conversation on screen has loaded and drawn its composer. */
let loaded = true;

const foot = (id: string) =>
  h(
    "div",
    { "data-slot": "composer-footer", id: `foot-${id}` },
    h("textarea", { defaultValue: "" }),
  );

/** The mark as a page's own layout effect found it. */
let found: string | undefined;
function Measures({ on }: { on: boolean }) {
  useLayoutEffect(() => {
    if (on) found = area().dataset.pageSwitch;
  }, [on]);
  return null;
}

/** A page area as PageArea draws it: a slot per page, the one on screen with `data-pane`. */
function Area() {
  const area = useRef<HTMLElement>(null);
  go = useNavigate();
  const { pathname } = useLocation();
  const current = (
    pathname.startsWith("/chat/")
      ? { id: "chat:" + pathname.slice(6), kind: "session", title: "", path: pathname }
      : pathname === "/apps"
        ? { id: "catalog", kind: "catalog", title: "", path: pathname }
        : null
  ) as OpenPage | null;
  usePageSwitch(area, current);
  const ids = [...new Set(["chat:new", current?.id].filter((id) => id !== undefined))];
  return h(
    "main",
    { ref: area },
    ids.map((id) =>
      h(
        "div",
        {
          key: id,
          "data-workspace-page": id,
          "data-pane": id === current?.id ? "full" : undefined,
        },
        (id === "chat:new" || (id.startsWith("chat:") && loaded)) && foot(id),
        h(Measures, { on: id === current?.id }),
      ),
    ),
  );
}

const area = () => host.querySelector("main")!;
const mark = () => area().dataset.pageSwitch;
/** The composers drawn: the picture held in place, or the one of the page on screen. */
const picture = () => area().querySelector<HTMLElement>(":scope > [data-slot=composer-footer]");
const visit = (to: string, replace = false) => act(async () => go(to, { replace }));
const pass = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

async function mount(at: string) {
  await act(async () => root.render(h(MemoryRouter, { initialEntries: [at] }, h(Area))));
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
    ],
  });
  document.documentElement.style.cssText =
    "--duration-spring-effects-default: 232ms; --duration-spring-effects-through: 51ms";
  // jsdom draws nothing: an element is on screen while it is in the document.
  Object.assign(HTMLElement.prototype, {
    checkVisibility(this: HTMLElement) {
      return this.isConnected;
    },
    getAnimations: () => [],
    animate: () => ({ finished: Promise.resolve() }),
  });
  loaded = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  for (const name of ["checkVisibility", "getAnimations", "animate"])
    delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
  document.documentElement.style.cssText = "";
});

describe("the page area's mark", () => {
  it("is on a switch of conversation while it lasts", async () => {
    await mount("/chat/a");
    expect(mark()).toBeUndefined();
    await visit("/chat/b");
    expect(found).toBe("conversation");
    expect(mark()).toBe("conversation");
    await pass(231);
    expect(mark()).toBe("conversation");
    await pass(1);
    expect(mark()).toBeUndefined();
  });

  it("is not on a change to or from another kind of page", async () => {
    await mount("/chat/a");
    await visit("/apps");
    expect(mark()).toBeUndefined();
    await visit("/chat/b");
    expect(mark()).toBeUndefined();
    await visit("/agents");
    expect(mark()).toBeUndefined();
  });

  it("takes a conversation with a focused app docked beside it for the conversation", () => {
    const [a, b, app] = [
      { id: "chat:a", kind: "session", title: "", path: "/chat/a" },
      { id: "chat:b", kind: "session", title: "", path: "/chat/b" },
      { id: "catalog", kind: "catalog", title: "", path: "/apps", catalogDock: true },
    ] as OpenPage[] as [OpenPage, OpenPage, OpenPage];
    const pages = [a, b, app];
    const showing = (current: OpenPage, ...visible: OpenPage[]) =>
      pageOnScreen(
        { pages, visible: visible.map((page) => page.id), focus: current.id } as never,
        current,
      );
    expect(pageSwitch(showing(app, a, app), showing(b, b), false)).toBe("conversation");
    // Shown alone, the app is the page.
    expect(showing(app, app)).toBe(app);
  });

  it("goes when the next change is an ordinary one", async () => {
    await mount("/chat/a");
    await visit("/chat/b");
    await visit("/apps");
    expect(mark()).toBeUndefined();
  });

  it("tells the first send from opening another conversation", async () => {
    await mount("/chat/new");
    await visit("/chat/made", true);
    expect(mark()).toBeUndefined();
    expect(picture()).not.toBeNull();
    await visit("/chat/new");
    await visit("/chat/other");
    expect(mark()).toBe("conversation");
    expect(picture()).toBeNull();
  });
});

describe("the composer through the first send", () => {
  async function send() {
    loaded = false;
    await mount("/chat/new");
    area().querySelector("textarea")!.value = "typed";
    await visit("/chat/made", true);
  }

  it("stands still until the conversation has drawn its own", async () => {
    await send();
    await pass(400);
    expect(picture()!.inert).toBe(true);
    expect(picture()!.querySelector("textarea")!.value).toBe("typed");
    expect(document.querySelectorAll("#foot-chat\\:new")).toHaveLength(1);
    expect(area().dataset.composerHeld).toBe("");
    // It loads: in the next frame the picture has gone, and the real one is no longer held back.
    loaded = true;
    area()
      .querySelector("[data-pane]")!
      .append(
        Object.assign(document.createElement("div"), {
          innerHTML: '<div data-slot="composer-footer">',
        }).firstChild!,
      );
    expect(picture()).not.toBeNull();
    await pass(17);
    expect(picture()).toBeNull();
    expect(area().dataset.composerHeld).toBeUndefined();
  });

  it("waits for the arriving page to have faded in", async () => {
    await send();
    const slot = area().querySelector<HTMLElement>("[data-pane]")!;
    slot.innerHTML = '<div data-slot="composer-footer">';
    slot.getAnimations = () => [{}] as Animation[];
    await pass(100);
    expect(picture()).not.toBeNull();
    slot.getAnimations = () => [];
    await pass(17);
    expect(picture()).toBeNull();
  });

  it("stands for as long as the conversation is loading", async () => {
    await send();
    const pane = area().querySelector("[data-pane]")!;
    for (const slot of ["skeleton", "history-loading"]) {
      pane.innerHTML = `<div data-slot="${slot}">`;
      await pass(5000);
      expect(picture()).not.toBeNull();
    }
    pane.innerHTML = '<div data-slot="composer-footer">';
    await pass(17);
    expect(picture()).toBeNull();
  });

  it("goes when the conversation never draws one, or another page takes over", async () => {
    await send();
    await pass(2100);
    expect(picture()).toBeNull();
    await visit("/chat/new");
    await visit("/chat/again", true);
    expect(picture()).not.toBeNull();
    await visit("/apps");
    expect(picture()).toBeNull();
  });
});
