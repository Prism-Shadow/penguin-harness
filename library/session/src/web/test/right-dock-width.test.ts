// @vitest-environment jsdom
/**
 * The right dock can take all the space left beside the conversation. The user's width
 * survives a reload in a smaller window and a double click restores the original default.
 */
import { expect, it, vi } from "vitest";
import { RESIZE_HANDLE_PX } from "@prismshadow/penguin-ui";
import {
  MIN_CONVERSATION_WIDTH,
  defaultWidthFor,
  dockWidthFor,
  panelWidth,
  persistPanelWidth,
  setPanelWidth,
} from "@prismshadow/penguin-library-session/web/dock/use-panel-width";

it("lets a drag pass half the window and restores the width when the row grows again", async () => {
  vi.stubGlobal("innerWidth", 1440);
  const row = 1160;
  const widest = row - MIN_CONVERSATION_WIDTH - RESIZE_HANDLE_PX;
  setPanelWidth(dockWidthFor(1200, row));
  expect(panelWidth()).toBe(widest);
  persistPanelWidth();

  vi.stubGlobal("innerWidth", 1024);
  vi.resetModules();
  const restored = await import("@prismshadow/penguin-library-session/web/dock/use-panel-width");
  expect(dockWidthFor(restored.panelWidth(), 744)).toBe(
    744 - MIN_CONVERSATION_WIDTH - RESIZE_HANDLE_PX,
  );
  expect(dockWidthFor(restored.panelWidth(), row)).toBe(widest);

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
  expect(dockWidthFor(720, 600)).toBe(600 - MIN_CONVERSATION_WIDTH - RESIZE_HANDLE_PX);
  expect(dockWidthFor(720, 300)).toBe(0);
});
