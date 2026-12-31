// @vitest-environment jsdom
/**
 * Where a docked app is drawn (lib/session-app-dock.tsx, SessionAppDockBody's anchor):
 * - Given two conversations with the same app docked, one leaving as the other arrives, the app
 *   stands in the dock that came last, and stays there when the other one goes.
 * - Given the one that came last goes first (the person went back), the app returns to the other.
 * - Given no dock left, the app has no place.
 */
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionAppDockBody, useDockBounds } from "../src/lib/session-app-dock";
import type { OpenPage } from "../src/lib/page-layout";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const app: OpenPage = { id: "catalog", kind: "catalog", title: "Apps", path: "/apps" };
/** The conversation whose dock stands at `at`. */
const chat = (at: number): OpenPage => ({
  id: `chat:${at}`,
  kind: "session",
  title: "Notes",
  path: `/chat/${at}`,
});
let host: HTMLDivElement;
let root: Root;
let left: number | undefined;

function App() {
  left = useDockBounds(app.id)?.left;
  return null;
}

/** The page area with a dock at each of `docks` (its left edge), in the order they came. */
function show(docks: number[]) {
  act(() =>
    root.render(
      h(
        "main",
        { "data-page-viewport": "" },
        h(App),
        docks.map((at) =>
          h(
            "div",
            { key: at, "data-at": at },
            h(SessionAppDockBody, { page: app, host: chat(at), active: true }),
          ),
        ),
      ),
    ),
  );
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const at = Number(this.closest<HTMLElement>("[data-at]")?.dataset.at ?? 0);
    return new DOMRect(at, 0, 400, 700);
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps the app in the dock that came last when the one before it goes", () => {
  show([500]);
  expect(left).toBe(500);
  show([500, 600]);
  expect(left).toBe(600);
  show([600]);
  expect(left).toBe(600);
  show([]);
  expect(left).toBeUndefined();
});

it("returns the app to the dock still there when the last one goes", () => {
  show([500]);
  show([500, 600]);
  show([500]);
  expect(left).toBe(500);
});
