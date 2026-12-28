/**
 * - A fast start or a hidden launch ends without opening a progress window.
 * - A slow start shows its most recent step with the actual launch time.
 * - A user request reveals progress immediately and cancels the delayed reveal.
 * - A failed background start offers Retry without waiting for a timer.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ServerStartFailure } from "../src/start-failure.js";
import { startProgressWindow } from "../src/start-progress-window.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function fixture(delay: number | null) {
  const panel = {
    show: vi.fn(),
    step: vi.fn(),
    fail: vi.fn(async () => "retry" as const),
    close: vi.fn(),
  };
  const open = vi.fn(() => panel);
  const start = startProgressWindow(open, delay);
  return { open, panel, start };
}

it("never allocates a renderer for fast or background launches", () => {
  for (const delay of [null, 800]) {
    const { open, start } = fixture(delay);
    start.step("load-plugins");
    vi.advanceTimersByTime(delay === null ? 10000 : 799);
    start.close();
    vi.advanceTimersByTime(1000);
    expect(open).not.toHaveBeenCalled();
  }
});

it("shows the current step and original start time, then tracks changes until close", () => {
  const began = Date.now();
  const { open, panel, start } = fixture(800);
  start.step("check-lock");
  start.step("load-plugins");
  vi.advanceTimersByTime(800);
  expect(open).toHaveBeenCalledWith(began);
  expect(panel.show).toHaveBeenCalledOnce();
  expect(panel.step.mock.calls).toEqual([["load-plugins"]]);
  start.step("build-app");
  expect(panel.step).toHaveBeenLastCalledWith("build-app");
  start.close();
  expect(panel.close).toHaveBeenCalledOnce();
});

it("does not steal focus again after a manual reveal", () => {
  const { panel, start } = fixture(800);
  start.show();
  expect(panel.show).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(800);
  expect(panel.show).toHaveBeenCalledOnce();
  start.close();
});

it("lets the user retry a failed tray launch immediately", async () => {
  const { panel, start } = fixture(null);
  const error = new ServerStartFailure("exited", { step: null, reason: null, tail: [] });
  expect(await start.fail(error)).toBe("retry");
  expect(panel.fail).toHaveBeenCalledWith(error);
  start.close();
});
