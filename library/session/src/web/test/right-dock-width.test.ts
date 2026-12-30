// @vitest-environment jsdom
/**
 * The right dock can take all the space left beside the conversation. The user's width
 * survives a reload in a smaller window and a double click restores the original default.
 */
import { expect, it, vi } from "vitest";
import { RESIZE_HANDLE_PX } from "@prismshadow/penguin-ui";
import {
  conversationWidthFor,
  defaultWidthFor,
  dockWidthLimit,
  panelWidth,
  persistPanelWidth,
  setPanelWidth,
} from "@prismshadow/penguin-library-session/web/dock/use-panel-width";

it("lets a drag pass half the window and restores the width when the row grows again", async () => {
  vi.stubGlobal("innerWidth", 1440);
  const row = 1160;
  const widest = row - 320 - RESIZE_HANDLE_PX;
  setPanelWidth(1200, dockWidthLimit(row, "m"));
  expect(panelWidth()).toBe(widest);
  persistPanelWidth();

  vi.stubGlobal("innerWidth", 1024);
  vi.resetModules();
  const restored = await import("@prismshadow/penguin-library-session/web/dock/use-panel-width");
  expect(Math.min(restored.panelWidth(), dockWidthLimit(744, "m"))).toBe(
    744 - 320 - RESIZE_HANDLE_PX,
  );
  expect(restored.panelWidth()).toBe(widest);

  restored.resetPanelWidth();
  expect(restored.panelWidth()).toBe(defaultWidthFor(1024));
  expect(localStorage.getItem("penguin.panelWidth")).toBeNull();
});

it("keeps the default size on small, ordinary and wide windows", () => {
  expect(defaultWidthFor(640)).toBe(320);
  expect(defaultWidthFor(1440)).toBe(576);
  expect(defaultWidthFor(2560)).toBe(720);
});

it("gives the chat room first when even the dock minimum would crowd it", () => {
  expect(dockWidthLimit(600, "m")).toBe(600 - 320 - RESIZE_HANDLE_PX);
  expect(dockWidthLimit(300, "m")).toBe(0);
  expect(conversationWidthFor("xl")).toBeGreaterThan(conversationWidthFor("m"));
  expect(dockWidthLimit(900, "xl")).toBe(900 - conversationWidthFor("xl") - RESIZE_HANDLE_PX);
});
