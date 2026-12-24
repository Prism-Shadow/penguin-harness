// @vitest-environment jsdom
/**
 * The start page's text gives way to what stands around it in the foot, so Send and the row under
 * the box stay in the window of a phone with a notice up (use-draft-height.ts).
 */
import { afterEach, expect, it } from "vitest";
import { mostHeight } from "../chat/use-draft-height";

afterEach(() => document.body.replaceChildren());

/** `starts`: how tall the quick starts are, all of them; a row is 35 px, with 5 px over it. */
function foot({
  page,
  foot,
  text,
  starts = 40,
}: Record<"page" | "foot" | "text", number> & { starts?: number }) {
  document.body.innerHTML =
    '<div data-prompt-input-room><div data-slot="examples"></div><div data-slot="prompt-input-dock"><textarea style="line-height: 26px; border-top: 12px solid"></textarea></div></div>';
  document.documentElement.style.fontSize = "16px";
  const tall = (
    selector: string,
    name: "clientHeight" | "offsetHeight" | "scrollHeight",
    height: number,
  ) => Object.defineProperty(document.querySelector(selector)!, name, { value: height });
  tall('[data-slot="examples"]', "scrollHeight", starts);
  tall("[data-prompt-input-room]", "clientHeight", page);
  tall('[data-slot="prompt-input-dock"]', "offsetHeight", foot);
  tall("textarea", "offsetHeight", text);
  return document.querySelector("textarea")!;
}

it("takes its share of the window while there is room", () => {
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
  expect(mostHeight(foot({ page: 740, foot: 260, text: 100 }), 0.4)).toBe(320);
});

it("stops where the foot would leave the page, whatever height it has now", () => {
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
  // 300 px stand around the text, and the quick starts with their air (45.4 px) stay over the foot.
  expect(mostHeight(foot({ page: 540, foot: 620, text: 320 }), 0.4)).toBeCloseTo(194.6);
  expect(mostHeight(foot({ page: 540, foot: 494, text: 194 }), 0.4)).toBeCloseTo(194.6);
});

it("leaves the quick starts up to two whole rows, and no more", () => {
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
  const left = (starts: number) =>
    mostHeight(foot({ page: 540, foot: 620, text: 320, starts }), 0.4);
  expect(left(74.8)).toBeCloseTo(159.8);
  expect(left(110)).toBeCloseTo(159.8);
});

it("keeps two lines before the page keeps its row, and one line at the least", () => {
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
  expect(mostHeight(foot({ page: 380, foot: 400, text: 100 }), 0.4)).toBe(64);
  expect(mostHeight(foot({ page: 350, foot: 400, text: 100 }), 0.4)).toBe(50);
  expect(mostHeight(foot({ page: 200, foot: 356, text: 56 }), 0.4)).toBe(38);
});
