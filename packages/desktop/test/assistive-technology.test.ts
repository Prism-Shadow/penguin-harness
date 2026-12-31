/**
 * What the shell tells its pages about assistive technology.
 *
 * - An app window's own page asks and hears whether one is in use; any other page hears no.
 * - Each time one starts or stops, every open window's page is told.
 */
import { expect, it } from "vitest";
import { ASSISTIVE_CHANNEL, installAssistiveTechnology } from "../src/assistive-technology.js";
import type { ControlledWindow, WindowControlEvent } from "../src/window-controls.js";

function fakeWindow() {
  const sent: unknown[][] = [];
  const window = { sent, destroyed: false, isDestroyed: () => window.destroyed };
  const webContents = { send: (...message: unknown[]) => sent.push(message) };
  return Object.assign(window, { webContents }) as unknown as ControlledWindow & typeof window;
}

it("tells the app's own pages whether a screen reader is in use, and when that changes", () => {
  const [one, two, closed] = [fakeWindow(), fakeWindow(), fakeWindow()];
  closed.destroyed = true;
  let ask = (_event: WindowControlEvent): unknown => undefined;
  let change = (_event: unknown, _enabled: boolean): void => undefined;
  const app = {
    accessibilitySupportEnabled: true,
    on: (_name: string, listener: typeof change) => (change = listener),
  };
  installAssistiveTechnology(
    { on: () => undefined, handle: (_channel, listener) => (ask = listener) },
    app,
    () => [one, two, closed],
    () => undefined,
  );
  const from = (sender: unknown) => ask({ sender } as WindowControlEvent);
  expect(from(one.webContents)).toBe(true);
  expect(from({ send: () => undefined })).toBe(false);

  change({}, false);
  expect(one.sent).toEqual([[ASSISTIVE_CHANNEL.changed, false]]);
  expect(two.sent).toEqual([[ASSISTIVE_CHANNEL.changed, false]]);
  expect(closed.sent).toEqual([]);
});
