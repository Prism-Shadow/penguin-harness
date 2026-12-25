/** @vitest-environment jsdom */
/**
 * When the built-in browser's pages let the pointer through
 * (plugins/browser-automation/src/web/pointer-yield.ts).
 *
 * - The browser's own drag cancels the press that began it, which hands the pointer back to the
 *   pages at once: text or a link can be dropped into one.
 * - A press in the app turns the pages transparent until it is released; a press on what the app
 *   draws in the layer itself (the operation bar over a page) leaves the layer alone, so its
 *   buttons hear their release and click.
 */
import { expect, it } from "vitest";
import { yieldPointerToApp } from "../../../plugins/browser-automation/src/web/pointer-yield";

const fire = (target: EventTarget, type: string, more: object = {}) =>
  target.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), more));

it("lets a press through to the app, but keeps a press on the layer's own bar on the bar", () => {
  const layer = document.body.appendChild(document.createElement("div"));
  const button = layer.appendChild(document.createElement("button"));
  const outside = document.body.appendChild(document.createElement("div"));
  const stop = yieldPointerToApp(layer);

  fire(outside, "pointerdown", { button: 0 });
  expect(layer.style.pointerEvents).toBe("none");
  fire(outside, "pointerup");
  expect(layer.style.pointerEvents).toBe("");
  fire(outside, "pointerdown", { button: 0 });
  fire(outside, "pointercancel");
  expect(layer.style.pointerEvents).toBe("");

  fire(button, "pointerdown", { button: 0 });
  expect(layer.style.pointerEvents).toBe("");
  fire(button, "pointerup");

  stop();
  layer.remove();
  outside.remove();
});
