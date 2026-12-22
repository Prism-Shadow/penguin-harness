// @vitest-environment jsdom
/**
 * The page area's change of page that the slots time differently (page-workspace/page-switch.ts),
 * through a real router:
 * - One conversation giving way to another marks the area "conversation", from the very commit of
 *   the change until the new page has faded in, and no longer: a later close is not part of it.
 * - Any other change has no mark.
 */
import { act, createElement as h, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenPage } from "@prismshadow/penguin-web/internal";
import { usePageSwitch } from "../page-workspace/page-switch";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let go: NavigateFunction;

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
    ids.map((id) => h("div", { key: id, "data-workspace-page": id })),
  );
}

const area = () => host.querySelector("main")!;
const mark = () => area().dataset.pageSwitch;
const visit = (to: string, replace = false) => act(async () => go(to, { replace }));
const pass = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

async function mount(at: string) {
  await act(async () => root.render(h(MemoryRouter, { initialEntries: [at] }, h(Area))));
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"],
  });
  document.documentElement.style.cssText =
    "--duration-spring-effects-default: 232ms; --duration-spring-effects-through: 51ms";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  document.documentElement.style.cssText = "";
});

describe("the page area's mark", () => {
  it("is on a switch of conversation while it lasts", async () => {
    await mount("/chat/a");
    expect(mark()).toBeUndefined();
    await visit("/chat/b");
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

  it("goes when the next change is an ordinary one", async () => {
    await mount("/chat/a");
    await visit("/chat/b");
    await visit("/apps");
    expect(mark()).toBeUndefined();
  });
});
