// @vitest-environment jsdom
/**
 * How one page gives way to another (page-workspace/page-switch.ts), and the composer that stays
 * through a first send (composer-hold.ts), through a real router:
 * - One conversation for another that is in memory: the one on screen stands, and the arriving one
 *   is unseen, until it has drawn its messages. Then they change places in that frame, with
 *   everything that moved in the arriving one at its end. No page fades.
 * - One that has to fetch its messages is there from the first frame, in one go too.
 * - A panel of it that comes back whole has its list when it is first seen, also when the wait ends
 *   early; the file follows in a later frame and holds up nothing (files/draw-in-steps.ts). Where
 *   nothing stands the panel is whole at once.
 * - A press on the page ends the wait. It lasts a tenth of a second at most, and goes on for the
 *   next one when the reader goes on before that. Going back to the one that stands, or deleting
 *   it, waits for nothing. An app docked beside both stays as it is.
 * - Any other change: the arriving page comes up from a visible strength at once, and nothing stands.
 *   So does New chat becoming the conversation it created (the route is replaced).
 * - The mark is on before any page's layout effect runs, since one that measures starts the slots'
 *   own fades, and while the address is ahead of the layout there is no change yet. The shell is
 *   told to stand from there on, and that it may change in the frame that shows the arriving page.
 * - After a first send there is a composer at full strength in every frame: a still picture of New
 *   chat's, inert, with its typed text, until the conversation draws its own; then only that one.
 * - A conversation that never draws one, or another change of page, lets the picture go.
 */
import { act, createElement as h, useLayoutEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ComposerFooter } from "@prismshadow/penguin-library-session/web/chat/body/composer-footer";
import type { OpenPage } from "@prismshadow/penguin-web/internal";
import { useDrawnInSteps } from "../files/draw-in-steps";
import { HOLDING } from "../page-workspace/composer-hold";
import { pageWaits, subscribePageWaits } from "../page-waits";
import { pageOnScreen, pageSwitch, usePageSwitch } from "../page-workspace/page-switch";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let go: NavigateFunction;
/** Whether the conversation on screen has loaded and drawn its composer. */
let loaded = true;
/** What stands for its messages until then: in memory and to be drawn, or a skeleton. */
let loading = "page-loading";

/** The chat page's own foot, so that another name for it fails here and not on screen. */
const foot = (id: string) =>
  h(ComposerFooter, null, h("textarea", { id: `foot-${id}`, defaultValue: "" }));
/** What the foot is drawn as, where a test puts one in by hand. */
const FOOT = renderToStaticMarkup(h(ComposerFooter, null));

/** The mark as a page's own layout effect found it. */
let found: string | undefined;
function Measures({ on }: { on: boolean }) {
  useLayoutEffect(() => {
    if (on) found = area().dataset.pageSwitch;
  }, [on]);
  return null;
}

/** Conversations have a panel that draws its list, then its file. */
let panel = false;
function Panel() {
  const ref = useRef<HTMLDivElement>(null);
  const { list, file, mark } = useDrawnInSteps(ref, true);
  return h("div", { ref, ...mark, "data-drawn": file ? "file" : list ? "list" : "" });
}

/** The pages dropped: a conversation that was deleted. */
let deleted: string[] = [];
/** An app docked beside every conversation. */
let docked = false;
/** The layout has not followed the address yet. */
let unsettled = false;
/** The reader asked for less motion. */
let reduced = false;

/** A page area as PageArea draws it: a slot per page visited, those on screen with `data-pane`. */
function Area() {
  const area = useRef<HTMLElement>(null);
  const visited = useRef(new Set(["chat:new"]));
  go = useNavigate();
  const { pathname } = useLocation();
  const current = (
    pathname.startsWith("/chat/")
      ? { id: "chat:" + pathname.slice(6), kind: "session", title: "", path: pathname }
      : pathname === "/apps"
        ? { id: "catalog", kind: "catalog", title: "", path: pathname }
        : null
  ) as OpenPage | null;
  usePageSwitch(area, unsettled ? undefined : current, pathname);
  const drawn = useRef(current);
  if (!unsettled) drawn.current = current;
  if (current) visited.current.add(current.id);
  const ids = [...visited.current].filter((id) => !deleted.includes(id));
  return h(
    "main",
    { ref: area },
    !current && h("div", { key: pathname, "data-page-route": pathname }),
    ids.map((id) =>
      h(
        "div",
        {
          key: id,
          "data-workspace-page": id,
          "data-pane": id === drawn.current?.id ? "full" : undefined,
          inert: id !== drawn.current?.id,
        },
        (id === "chat:new" || (id.startsWith("chat:") && loaded)) && foot(id),
        id.startsWith("chat:") && !loaded && h("div", { "data-slot": loading }),
        panel && id.startsWith("chat:") && id !== "chat:new" && h(Panel),
        h(Measures, { on: id === current?.id }),
      ),
    ),
    docked && h("div", { "data-workspace-page": "app", "data-pane": "right" }),
  );
}

const area = () => host.querySelector("main")!;
const mark = () => area().dataset.pageSwitch;
const slot = (id: string) => area().querySelector<HTMLElement>(`[data-workspace-page="${id}"]`)!;
const waits = () => area().dataset.pageWait !== undefined;
/** The pages standing in for one being laid out. */
const stand = () =>
  [...area().querySelectorAll<HTMLElement>("[data-stands]")].map((el) => el.dataset.workspacePage);
/** Every fade of a whole page: which page, from what strength, and whether it was called off. */
let fades: { page: string; from: number; ms: number; cancelled: boolean }[] = [];
/** A frame of the screen, as the faked clock counts them. */
const frame = () => pass(16);
/** The composers drawn: the picture held in place, or the one of the page on screen. */
const picture = () => area().querySelector<HTMLElement>(":scope > [aria-hidden=true]");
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
    "--duration-spring-effects-default: 232ms; --duration-spring-effects-fast: 153ms; --duration-spring-effects-through: 51ms";
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduced && query.includes("reduced-motion"),
    addEventListener() {},
    removeEventListener() {},
  }));
  // jsdom draws nothing: an element is on screen while it is in the document.
  Object.assign(HTMLElement.prototype, {
    checkVisibility(this: HTMLElement) {
      return this.isConnected;
    },
    getAnimations: () => [],
    animate(
      this: HTMLElement,
      { opacity }: { opacity: number[] },
      { duration }: KeyframeAnimationOptions,
    ) {
      const page = this.dataset.workspacePage ?? this.dataset.pageRoute;
      if (!page) return { finished: Promise.resolve() };
      const fade = { page, from: opacity[0]!, ms: Number(duration), cancelled: false };
      fades.push(fade);
      return { cancel: () => (fade.cancelled = true) };
    },
  });
  [loaded, loading] = [true, "page-loading"];
  [deleted, fades, docked, unsettled, reduced, panel] = [[], [], false, false, false, false];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const name of ["checkVisibility", "getAnimations", "animate"])
    delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
  document.documentElement.style.cssText = "";
});

describe("one conversation for another", () => {
  /** On conversation a, then on b, which loads. */
  async function opens() {
    await mount("/chat/a");
    loaded = false;
    await visit("/chat/b");
  }
  /** What b loads has come. */
  const load = () => slot("chat:b").querySelector(`[data-slot=${loading}]`)!.remove();

  it("stands until the other has drawn its messages, then both change in that very frame", async () => {
    await opens();
    expect(found).toBe("conversation");
    expect([waits(), stand()]).toEqual([true, ["chat:a"]]);
    await pass(48);
    expect([waits(), stand()]).toEqual([true, ["chat:a"]]);
    load();
    await frame();
    expect([waits(), stand()]).toEqual([false, []]);
    // The slots' own fades stay off for the change itself, and come back after it.
    expect(mark()).toBe("conversation");
    await pass(232);
    expect(mark()).toBeUndefined();
    expect(fades).toEqual([]);
  });

  it("turns inert with the frame it is gone in, and gives up the keyboard at once", async () => {
    const inert = (id: string) => slot(id).hasAttribute("inert");
    await mount("/chat/a");
    slot("chat:a").querySelector("textarea")!.focus();
    getSelection()!.selectAllChildren(slot("chat:a"));
    loaded = false;
    await visit("/chat/b");
    expect(document.activeElement).toBe(document.body);
    expect([inert("chat:a"), inert("chat:b")]).toEqual([false, false]);
    expect(getSelection()!.rangeCount).toBe(1);
    load();
    await frame();
    expect([inert("chat:a"), inert("chat:b")]).toEqual([true, false]);
    // A caret left in it would have the browser lay the hidden page out to find it.
    expect(getSelection()!.rangeCount).toBe(0);
    // Gone back to while it stands, it is a page like any other.
    loaded = false;
    await visit("/chat/c");
    await visit("/chat/b");
    expect([inert("chat:b"), inert("chat:c")]).toEqual([false, true]);
  });

  const drawn = (id: string) => slot(id).querySelector<HTMLElement>("[data-drawn]")!.dataset.drawn;
  it("stands until a panel that comes back whole has its list, never for its file", async () => {
    panel = true;
    await mount("/chat/a");
    expect(drawn("chat:a")).toBe("file");
    await visit("/chat/b");
    expect([waits(), drawn("chat:b")]).toEqual([true, ""]);
    const seen: unknown[] = [];
    while (waits()) await frame();
    seen.push(drawn("chat:b"));
    for (let i = 0; i < 4; i++) {
      await frame();
      seen.push(drawn("chat:b"));
    }
    expect([seen[0], seen.at(-1)]).toEqual(["list", "file"]);
    expect(waits()).toBe(false);
  });

  it("has that list when a press ends the wait, and all of it where no page stands", async () => {
    panel = true;
    await mount("/chat/a");
    await visit("/chat/b");
    await act(async () => {
      slot("chat:b").dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect([waits(), drawn("chat:b")]).toEqual([false, "list"]);
    for (let i = 0; i < 4; i++) await frame();
    expect(drawn("chat:b")).toBe("file");
    await visit("/apps");
    await visit("/chat/c");
    expect([waits(), drawn("chat:c")]).toEqual([false, "file"]);
  });

  it("is there from its first frame when it has nothing to load", async () => {
    await mount("/chat/a");
    await visit("/chat/b");
    // The callback of the first frame, before it is painted.
    await frame();
    expect([waits(), stand()]).toEqual([false, []]);
  });

  it("is shown with what moved in it at its end, but for what never ends or has not begun", async () => {
    await opens();
    const motion = (endTime: number, delay = 0) => ({
      timeline: document.timeline,
      effect: { getComputedTiming: () => ({ endTime, delay, localTime: 80 }) },
      finish: vi.fn(),
    });
    const [fade, spinner] = [motion(232), motion(Infinity)];
    const [late, begun] = [motion(300, 150), motion(300, 60)];
    slot("chat:b").getAnimations = () => [fade, spinner, late, begun] as unknown as Animation[];
    await frame();
    expect(fade.finish).not.toHaveBeenCalled();
    load();
    await frame();
    expect(fade.finish).toHaveBeenCalledTimes(1);
    expect(begun.finish).toHaveBeenCalledTimes(1);
    expect(spinner.finish).not.toHaveBeenCalled();
    expect(late.finish).not.toHaveBeenCalled();
  });

  it("does not stand for one that has to fetch its messages: it is there from the first frame", async () => {
    for (loading of ["skeleton", "history-loading"]) {
      await opens();
      // The callback of the first frame, before it is painted.
      await frame();
      expect([waits(), stand()]).toEqual([false, []]);
      expect(mark()).toBe("conversation");
      expect(slot("chat:b").querySelector(`[data-slot=${loading}]`)).not.toBeNull();
      expect(fades).toEqual([]);
      await act(async () => root.unmount());
      root = createRoot(host);
      loaded = true;
    }
  });

  it("ends the wait for a press on the page, which is the arriving one's", async () => {
    await opens();
    slot("chat:b").dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect([waits(), stand()]).toEqual([false, []]);
    // Nothing is left that would answer the next press.
    await pass(232);
    expect(mark()).toBeUndefined();
  });

  it("stands for a tenth of a second at most, should the other never be drawn", async () => {
    await opens();
    await pass(96);
    expect(stand()).toEqual(["chat:a"]);
    await frame();
    expect([waits(), stand()]).toEqual([false, []]);
  });

  it("stands for the next one too when the reader goes on, never one that was not seen", async () => {
    await opens();
    await visit("/chat/c");
    expect([waits(), stand()]).toEqual([true, ["chat:a"]]);
    await visit("/chat/a");
    expect([waits(), stand()]).toEqual([false, []]);
  });

  it("keeps an app docked beside both on screen", async () => {
    docked = true;
    await opens();
    expect(stand()).toEqual(["chat:a", "app"]);
  });

  it("waits for nothing when the one on screen was deleted", async () => {
    await mount("/chat/a");
    [deleted, loaded] = [["chat:a"], false];
    await visit("/chat/b");
    expect([waits(), stand()]).toEqual([false, []]);
  });

  it("is told once the layout has followed the address", async () => {
    await mount("/chat/a");
    unsettled = true;
    await visit("/chat/b");
    expect([mark(), waits()]).toEqual([undefined, false]);
  });

  it("has the shell stand with it, from the new address until the other is shown", async () => {
    await mount("/chat/a");
    expect(pageWaits()).toBe(false);
    unsettled = true;
    await visit("/chat/b");
    expect(pageWaits()).toBe(true);
    unsettled = false;
    await visit("/chat/b");
    expect([pageWaits(), stand()]).toEqual([true, ["chat:a"]]);
    // The shell is told in the frame that shows the other, with nothing standing any more.
    const told: unknown[] = [];
    const off = subscribePageWaits(() => told.push([pageWaits(), stand()]));
    await frame();
    expect(told).toEqual([[false, []]]);
    off();
    // Nothing stands before a page of the app's own.
    await visit("/agents");
    expect(pageWaits()).toBe(false);
  });

  it("takes a conversation with a focused app docked beside it for the conversation", () => {
    const [a, b, app] = [
      { id: "chat:a", kind: "session", title: "", path: "/chat/a" },
      { id: "chat:b", kind: "session", title: "", path: "/chat/b" },
      { id: "catalog", kind: "catalog", title: "", path: "/apps", catalogDock: true },
    ] as OpenPage[] as [OpenPage, OpenPage, OpenPage];
    const pages = [a, b, app];
    const showing = (current: OpenPage | null, ...visible: OpenPage[]) =>
      pageOnScreen({ pages, visible: visible.map((page) => page.id), focus: "" } as never, current);
    expect(showing(app, a, app)).toBe(a);
    expect(pageSwitch(a, b, false)).toBe("conversation");
    // Shown alone, the app is the page; at an address outside the workspace there is none.
    expect(showing(app, app)).toBe(app);
    expect(showing(null, a, app)).toBeNull();
    // The address is already b's, the slots still show a.
    expect(showing(b, a)).toBeUndefined();
  });
});

describe("any other change of page", () => {
  it("brings the arriving page up from a visible strength at once, and nothing stands", async () => {
    await mount("/chat/a");
    expect(fades).toEqual([]);
    loaded = false;
    for (const [to, page] of [
      ["/apps", "catalog"],
      ["/agents", "/agents"],
      ["/agents/one", "/agents/one"],
      ["/chat/b", "chat:b"],
    ] as const) {
      await visit(to);
      expect(mark()).toBe("page");
      expect([waits(), stand()]).toEqual([false, []]);
      expect(fades.at(-1)).toEqual({ page, from: 0.6, ms: 232, cancelled: false });
    }
    // One change ends the fade of the one before: a page left is gone at once.
    expect(fades.map((fade) => fade.cancelled)).toEqual([true, true, true, false]);
    await pass(232);
    expect(mark()).toBeUndefined();
  });

  it("keeps that fade under reduced motion, on the fast spring", async () => {
    reduced = true;
    await mount("/chat/a");
    await visit("/agents");
    expect(fades).toEqual([{ page: "/agents", from: 0.6, ms: 153, cancelled: false }]);
  });

  it("ends the wait of a conversation left before it was seen", async () => {
    await mount("/chat/a");
    loaded = false;
    await visit("/chat/b");
    await visit("/apps");
    expect([mark(), waits(), stand()]).toEqual(["page", false, []]);
  });

  it("tells the first send from opening another conversation", async () => {
    await mount("/chat/new");
    await visit("/chat/made", true);
    expect(mark()).toBe("sent");
    expect([waits(), fades.at(-1)?.page]).toEqual([false, "chat:made"]);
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
          innerHTML: FOOT,
        }).firstChild!,
      );
    expect(picture()).not.toBeNull();
    await pass(17);
    expect(picture()).toBeNull();
    expect(area().dataset.composerHeld).toBeUndefined();
  });

  it("holds back the pages' own composers, not the picture, and names no mark that changes with the page", async () => {
    await send();
    const held = HOLDING.slice(HOLDING.indexOf("&") + 1, HOLDING.lastIndexOf("]:")).replaceAll(
      "_",
      " ",
    );
    const found = [...document.querySelectorAll(held)];
    expect(found).toHaveLength(1);
    expect(found[0]!.closest("[data-workspace-page]")).not.toBeNull();
    expect(found).not.toContain(picture());
    // A change of `data-pane` would style everything in the page with a `data-slot` again.
    expect(HOLDING).not.toContain("data-pane");
  });

  it("waits for the arriving page to have faded in", async () => {
    await send();
    const slot = area().querySelector<HTMLElement>("[data-pane]")!;
    slot.innerHTML = FOOT;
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
    for (const slot of ["skeleton", "history-loading", "page-loading"]) {
      pane.innerHTML = `<div data-slot="${slot}">`;
      await pass(5000);
      expect(picture()).not.toBeNull();
    }
    pane.innerHTML = FOOT;
    await pass(17);
    expect(picture()).toBeNull();
  });

  it("goes when the conversation never draws one, or another page takes over", async () => {
    await send();
    // It failed: neither loading any more nor drawing a composer.
    area().querySelector("[data-pane] [data-slot=page-loading]")!.remove();
    await pass(2100);
    expect(picture()).toBeNull();
    await visit("/chat/new");
    await visit("/chat/again", true);
    expect(picture()).not.toBeNull();
    await visit("/apps");
    expect(picture()).toBeNull();
  });
});
