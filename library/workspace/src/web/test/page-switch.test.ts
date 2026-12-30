// @vitest-environment jsdom
/**
 * One conversation for another, through a real router: the one on screen stands until the other has
 * drawn its messages, so the area is never empty and never flickers, and takes no typing meanwhile.
 * Through a first send there is a composer in every frame: a still picture of New chat's, until the
 * conversation draws its own.
 */
import { act, createElement as h, useRef } from "react";
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ComposerFooter } from "@prismshadow/penguin-library-session/web/chat/body/composer-footer";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import type { OpenPage } from "@prismshadow/penguin-web/internal";
import { usePageSwitch } from "../page-workspace/page-switch";

let go: NavigateFunction;
/** Whether the conversation on screen has loaded and drawn its composer. */
let loaded: boolean;
let fades: number;

/** A page area as PageArea draws it: a slot per page visited, the one on screen with `data-pane`. */
function Area() {
  const area = useRef<HTMLElement>(null);
  const visited = useRef(new Set<string>());
  go = useNavigate();
  const { pathname } = useLocation();
  const id = "chat:" + pathname.slice(6);
  usePageSwitch(area, { id, kind: "session", title: "", path: pathname } as OpenPage, pathname);
  visited.current.add(id);
  return h(
    "main",
    { ref: area },
    [...visited.current].map((page) =>
      h(
        "div",
        {
          key: page,
          "data-workspace-page": page,
          "data-pane": page === id ? "full" : undefined,
          inert: page !== id,
        },
        page === "chat:new" || loaded
          ? h(ComposerFooter, null, h("textarea", { defaultValue: "" }))
          : h("div", { "data-slot": "page-loading" }),
      ),
    ),
  );
}

const area = () => document.querySelector("main")!;
const slot = (id: string) => area().querySelector<HTMLElement>(`[data-workspace-page="${id}"]`)!;
const stands = () => area().querySelector<HTMLElement>("[data-stands]")?.dataset.workspacePage;
/** The picture of the composer that is held in place. */
const picture = () => area().querySelector<HTMLElement>(":scope > [aria-hidden=true]");
const visit = (to: string, replace = false) => act(async () => go(to, { replace }));
const pass = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const open = (at: string) => mount(h(MemoryRouter, { initialEntries: [at] }, h(Area)));

beforeEach(() => {
  [loaded, fades] = [true, 0];
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
    ],
  });
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  // jsdom draws nothing: an element is on screen while it is in the document.
  Object.assign(HTMLElement.prototype, {
    checkVisibility(this: HTMLElement) {
      return this.isConnected;
    },
    getAnimations: () => [],
    animate(this: HTMLElement) {
      if (this.dataset.workspacePage) fades += 1;
      return { finished: Promise.resolve(), cancel() {} };
    },
  });
});
afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const name of ["checkVisibility", "getAnimations", "animate"])
    Reflect.deleteProperty(HTMLElement.prototype, name);
});

it("stands until the other has drawn its messages, and gives up the keyboard at once", async () => {
  await open("/chat/a");
  slot("chat:a").querySelector("textarea")!.focus();
  loaded = false;
  await visit("/chat/b");
  expect([stands(), document.activeElement]).toEqual(["chat:a", document.body]);
  await pass(48);
  expect(stands()).toBe("chat:a");
  slot("chat:b").querySelector("[data-slot=page-loading]")!.remove();
  await pass(16);
  expect([stands(), fades]).toEqual([undefined, 0]);
  expect(slot("chat:a").hasAttribute("inert")).toBe(true);
});

it("stands for a tenth of a second at most, or until a press on the page", async () => {
  await open("/chat/a");
  loaded = false;
  await visit("/chat/b");
  await pass(112);
  expect(stands()).toBeUndefined();
  loaded = true;
  await visit("/chat/a");
  await pass(300);
  loaded = false;
  await visit("/chat/c");
  expect(stands()).toBe("chat:a");
  slot("chat:c").dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(stands()).toBeUndefined();
});

it("keeps a composer in place through the first send", async () => {
  await open("/chat/new");
  area().querySelector("textarea")!.value = "typed";
  loaded = false;
  await visit("/chat/made", true);
  await pass(400);
  expect(picture()!.inert).toBe(true);
  expect(picture()!.querySelector("textarea")!.value).toBe("typed");
  loaded = true;
  slot("chat:made").innerHTML = slot("chat:new").innerHTML;
  await pass(17);
  expect(picture()).toBeNull();
});

it("lets the picture go when the conversation never draws a composer", async () => {
  await open("/chat/new");
  loaded = false;
  await visit("/chat/made", true);
  slot("chat:made").replaceChildren();
  await pass(2100);
  expect(picture()).toBeNull();
});
