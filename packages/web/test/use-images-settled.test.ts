/**
 * @vitest-environment jsdom
 *
 * The wait for a surface's pictures (lib/use-images-settled.ts).
 *
 * Given a surface whose pictures are all there,
 * When it comes up,
 * Then it is drawn once and never held back.
 *
 * Given one whose picture is still fetched,
 * Then it is held back until the picture has loaded.
 */
import { act, createElement as h, useRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useImagesSettled } from "../src/lib/use-images-settled";
import { mount, unmountAll } from "./helpers/dom";

const drawn: boolean[] = [];
function Surface() {
  const root = useRef<HTMLDivElement>(null);
  const settled = useImagesSettled(root, true, 5000);
  drawn.push(settled);
  return h("div", { ref: root, hidden: !settled }, h("img", { src: "/icon.png" }));
}
const surface = () => document.querySelector("img")!.parentElement!;

afterEach(async () => {
  vi.restoreAllMocks();
  await unmountAll();
  drawn.length = 0;
});

it("draws a surface once when its pictures are all there", async () => {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  await mount(h(Surface));
  expect(drawn).toEqual([true]);
  expect(surface().hidden).toBe(false);
});

it("holds a surface back until the picture it still fetches has loaded", async () => {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
  await mount(h(Surface));
  expect(surface().hidden).toBe(true);
  await act(async () => void document.querySelector("img")!.dispatchEvent(new Event("load")));
  expect(surface().hidden).toBe(false);
});
