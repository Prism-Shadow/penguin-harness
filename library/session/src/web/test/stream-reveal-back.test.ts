/** @vitest-environment jsdom */
/**
 * A reply still being written whose view goes off screen and comes back (use-stream-reveal.ts).
 * Read right after the commit, so before the frame is painted and before the reveal's own frames.
 *
 * Given a reply read up to a point,
 * When its view mounts again, or is shown again after `<Activity mode="hidden">`,
 * Then all that was written meanwhile is there at once, with no run of it fading in.
 *
 * Given a short reply that began while its transcript was off screen,
 * When the transcript comes back and says it was there,
 * Then it is there whole; the same reply arriving in a transcript on screen is written out.
 */
import { Activity, createElement as h } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { useStreamReveal } from "../chat/stream/use-stream-reveal";
import { mount, unmountAll, type Mounted } from "@prismshadow/penguin-web/test-helpers/dom";

interface Props {
  text: string;
  there?: boolean;
}
function Reply({ text, there }: Props) {
  const { revealed, arrivals } = useStreamReveal(text, true, there);
  return h("p", { "data-fading": arrivals.length }, revealed);
}
const drawn = (page: Mounted) => page.container.querySelector("p")!;
const words = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => `word${from + i} `).join("");

beforeEach(() => {
  document.documentElement.setAttribute(
    "style",
    "--ui-stream-reveal: fade; --ui-stream-rate: 220; --ui-reveal-duration: 300ms",
  );
});
afterEach(async () => {
  await unmountAll();
  document.documentElement.removeAttribute("style");
});

it("a view that mounts again has all that was written meanwhile", async () => {
  const read = words(200);
  const page = await mount(h(Reply, { text: read }));
  await page.rerender(h("i"));
  const now = read + words(400, 200);
  await page.rerender(h(Reply, { text: now }));
  expect(drawn(page).textContent).toBe(now);
  expect(drawn(page).dataset.fading).toBe("0");
});

it("a view kept hidden has it too, in the commit that shows it", async () => {
  const at = (mode: "visible" | "hidden", text: string) =>
    h(Activity, { mode, children: h(Reply, { text }) });
  const read = words(200);
  const page = await mount(at("visible", read));
  await page.rerender(at("hidden", read));
  const now = read + words(400, 200);
  await page.rerender(at("visible", now));
  expect(drawn(page).textContent).toBe(now);
  expect(drawn(page).dataset.fading).toBe("0");
});

it("a short reply is whole if it was there, and written out if it arrives", async () => {
  const text = words(20);
  const there = await mount(h(Reply, { text, there: true }));
  expect(drawn(there).textContent).toBe(text);
  const arrives = await mount(h(Reply, { text: `Another ${text}` }));
  expect(drawn(arrives).textContent).toBe("");
});
