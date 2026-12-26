// @vitest-environment jsdom
/**
 * What the row beside a right dock is told of it (dock-frame.tsx): the row's rules read it there.
 *
 * - Given a right dock, when it opens, covers the page and closes, then the row says so in the very
 *   change that says it on the dock: a frame between the two would show the row jump.
 * - Given a dock at the bottom, or one that goes, then the row says nothing.
 */
import { afterEach, expect, it } from "vitest";
import { createElement as h } from "react";
import { DockFrame } from "@prismshadow/penguin-library-session/web/dock/dock-frame";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const row = (dock: { open: boolean; full?: boolean; position?: "right" | "bottom" } | null) =>
  h(
    "div",
    { "data-dock-row": "" },
    dock &&
      h(DockFrame, {
        position: dock.position ?? "right",
        open: dock.open,
        size: "400px",
        contentSize: 400,
        animate: false,
        fullscreen: dock.full ?? false,
        value: "notes",
        onValueChange: () => {},
        onHide: () => {},
        header: h("div", null, "Header"),
        children: h("div", null, "Body"),
      }),
  );
const mark = () => document.querySelector<HTMLElement>("[data-dock-row]")!.dataset["rightDock"];
const onDock = () => document.querySelector<HTMLElement>('[data-testid="dock"]')!.dataset;

afterEach(unmountAll);

it("says that the right dock is open, over the page, or neither", async () => {
  const { rerender } = await mount(row({ open: false }));
  expect(mark()).toBeUndefined();
  await rerender(row({ open: true }));
  expect(mark()).toBe("open");
  await rerender(row({ open: true, full: true }));
  expect(onDock()["fullscreen"]).toBe("full");
  expect(mark()).toBe("full");
  await rerender(row({ open: true }));
  expect(onDock()["fullscreen"]).toBeUndefined();
  expect(mark()).toBe("open");
  await rerender(row({ open: false }));
  expect(mark()).toBeUndefined();
});

it("says nothing of a dock at the bottom, or of one that is gone", async () => {
  const { rerender } = await mount(row({ open: true, position: "bottom" }));
  expect(mark()).toBeUndefined();
  await rerender(row({ open: true }));
  expect(mark()).toBe("open");
  await rerender(row(null));
  expect(mark()).toBeUndefined();
});
