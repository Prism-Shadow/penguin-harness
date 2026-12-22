/**
 * Bringing the window before the user (lib/window-bridge.ts), as the click on a notification does.
 *
 * - Given the desktop shell, it is asked to show the window, which may be hidden in the tray.
 * - Given a browser, or a shell too old to be asked, the page focuses its own window.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { bringWindowForward } from "../src/lib/window-bridge";

afterEach(() => void vi.unstubAllGlobals());

/** The page's window, with what the shell hands it. */
function pageWindow(bridge?: Record<string, unknown>) {
  const focus = vi.fn();
  vi.stubGlobal("window", { focus, ...(bridge ? { penguinWindow: bridge } : {}) });
  return focus;
}

describe("bringWindowForward", () => {
  it("asks the desktop shell to show the window", () => {
    const bringForward = vi.fn();
    pageWindow({ toggleMaximize: () => undefined, bringForward });
    bringWindowForward();
    expect(bringForward).toHaveBeenCalledOnce();
  });

  it("focuses the page's own window where there is no such shell", () => {
    for (const bridge of [undefined, { toggleMaximize: () => undefined }]) {
      const focus = pageWindow(bridge);
      bringWindowForward();
      expect(focus).toHaveBeenCalledOnce();
    }
  });
});
