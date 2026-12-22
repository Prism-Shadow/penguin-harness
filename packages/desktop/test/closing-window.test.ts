/**
 * A closed window's storage goes to the disk (src/closing-window.ts).
 *
 * - Given any window of the app, once it has closed, and not before, its session is told to write
 *   what it holds; the window itself is not asked for anything by then.
 */
import { EventEmitter } from "node:events";
import { expect, it } from "vitest";
import { storeWhenWindowsClose, type ClosingWindow } from "../src/closing-window.js";

it("writes what a window's page stored once the window has closed", () => {
  const app = new EventEmitter();
  storeWhenWindowsClose(app as never);
  const written: string[] = [];
  const open = (name: string) => {
    let closed = false;
    const window = Object.assign(new EventEmitter(), {
      get webContents() {
        if (closed) throw new Error("Object has been destroyed");
        return { session: { flushStorageData: () => void written.push(name) } };
      },
      close: () => {
        closed = true;
        window.emit("closed");
      },
    });
    app.emit("browser-window-created", {}, window as unknown as ClosingWindow);
    return window;
  };
  const [first, second] = [open("first"), open("second")];
  second.emit("close");
  expect(written).toEqual([]);
  second.close();
  expect(written).toEqual(["second"]);
  first.close();
  expect(written).toEqual(["second", "first"]);
});
