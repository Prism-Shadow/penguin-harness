// @vitest-environment jsdom
/**
 * The corner column follows the composer it keeps clear of (lib/corner-clearance.ts), in a page.
 *
 * - Given a composer reaching under the corner, the column stands above its top edge.
 * - When a bottom dock opens under the conversation, the composer is pushed up without changing
 *   size: the box around it shrinks, and the column follows the composer's new top edge, so the
 *   download window never covers its send button.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement as h, useEffect, useRef } from "react";
import { followCornerPlace, useKeepCornerClear } from "../src/lib/corner-clearance";
import { mount, run, unmountAll } from "./helpers/dom";

vi.mock("../src/components/downloads/downloads-panel", () => ({
  DownloadsPanel: () => null,
  useDownloadsPanelShown: () => false,
}));

const { CornerStack } = await import("../src/web-app/corner-stack");

/** A ResizeObserver that reports only the boxes it was asked to watch. */
const watched = new Set<Element>();
let report: (() => void) | null = null;
class FakeResizeObserver {
  constructor(callback: () => void) {
    report = callback;
  }
  observe(target: Element) {
    watched.add(target);
  }
  unobserve(target: Element) {
    watched.delete(target);
  }
  disconnect() {
    watched.clear();
  }
}
/** The browser's report of `box` changing size. */
const resized = async (box: Element) => {
  if (watched.has(box)) await run(() => report?.());
};

let composerTop = 600;
let bottom: number | null = null;

function Page() {
  const ref = useRef<HTMLDivElement>(null);
  useKeepCornerClear(ref);
  useEffect(() => followCornerPlace((place) => (bottom = place?.bottom ?? null)), []);
  return h(
    "div",
    { id: "conversation" },
    h("div", {
      id: "composer",
      ref: (element: HTMLDivElement | null) => {
        ref.current = element;
        if (element !== null) {
          element.getBoundingClientRect = () =>
            ({ left: 300, right: 1000, top: composerTop, width: 700, height: 140 }) as DOMRect;
        }
      },
    }),
  );
}

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
  watched.clear();
  composerTop = 600;
});

describe("the corner column beside a composer that moves", () => {
  it("follows the composer up when a dock opening under the conversation pushes it there", async () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("innerWidth", 1024);
    vi.stubGlobal("innerHeight", 768);
    await mount(h(Page));
    expect(bottom).toBe(768 - 600 + 8);

    // The dock takes the conversation's lower half: the conversation shrinks, the composer keeps
    // its size and moves up.
    composerTop = 300;
    await resized(document.getElementById("conversation")!);
    expect(bottom).toBe(768 - 300 + 8);
  });

  it("asks nothing of the composer of a page that was left", async () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("innerWidth", 1024);
    vi.stubGlobal("innerHeight", 768);
    await mount(h(Page));
    const page = document.getElementById("conversation")!;
    page.dataset.workspacePage = "chat:a";
    await resized(page);
    expect(bottom).toBe(768 - 600 + 8);

    page.setAttribute("inert", "");
    const asked = vi.spyOn(document.getElementById("composer")!, "getBoundingClientRect");
    await resized(page);
    expect(bottom).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });

  it("positions the bottom toast viewport directly without injecting a <style> tag", async () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("innerWidth", 1024);
    vi.stubGlobal("innerHeight", 768);

    const existingStyles = document.querySelectorAll("style").length;
    await mount(h("div", null, h(Page), h(CornerStack)));
    expect(document.querySelectorAll("style").length).toBe(existingStyles);

    // A late-mounted bottom toast viewport picks up the clearance immediately.
    const portal = document.createElement("div");
    const viewport = document.createElement("div");
    viewport.setAttribute("data-slot", "toast-viewport");
    viewport.setAttribute("data-position", "bottom-right");
    portal.appendChild(viewport);
    document.body.appendChild(portal);
    await Promise.resolve();
    expect(viewport.style.bottom).toBe(`${768 - 600 + 8}px`);

    composerTop = 320;
    await resized(document.getElementById("conversation")!);
    expect(viewport.style.bottom).toBe(`${768 - 320 + 8}px`);
    expect(document.querySelectorAll("style").length).toBe(existingStyles);

    // If a mounted toast viewport switches from bottom-* to top-*, inline bottom is cleared.
    viewport.setAttribute("data-position", "top-right");
    await Promise.resolve();
    expect(viewport.style.bottom).toBe("");

    // Switching back to a bottom-* position re-applies the current clearance.
    viewport.setAttribute("data-position", "bottom-left");
    await Promise.resolve();
    expect(viewport.style.bottom).toBe(`${768 - 320 + 8}px`);

    await unmountAll();
    expect(viewport.style.bottom).toBe("");
    portal.remove();
  });
});
