// @vitest-environment jsdom
/**
 * The question before the page goes (lib/use-ask-before-leaving.ts): asked for as long as
 * something would be lost, and no longer, also once whoever asked for it is gone.
 */
import { createElement as h } from "react";
import { expect, it } from "vitest";
import { useAskBeforeLeaving } from "../src/lib/use-ask-before-leaving";
import { mount, unmountAll } from "./helpers/dom";

function Asks({ active }: { active: boolean }) {
  useAskBeforeLeaving(active);
  return null;
}

const refused = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

it("asks before the page goes only while something is unsaved", async () => {
  await mount(h(Asks, { active: false }));
  expect(refused()).toBe(false);
  await mount(h(Asks, { active: true }));
  expect(refused()).toBe(true);
  await unmountAll();
  expect(refused()).toBe(false);
});
