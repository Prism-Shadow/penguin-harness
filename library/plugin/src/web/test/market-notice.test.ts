// @vitest-environment jsdom
/**
 * The market's one notice line under its header:
 * - updates waiting and plugins this build cannot fully run share one sentence;
 * - Update opens the bulk confirmation and Dismiss clears the update count, as text actions;
 * - the text actions identify only the updates, even when the line also reports incompatibility;
 * - with nothing to update, the line only says what cannot run, with no action;
 * - with nothing waiting at all, there is no line.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MarketNotice,
  type MarketNoticeProps,
} from "@prismshadow/penguin-library-plugin/web/market-notice";
import { LocaleProvider, setActiveStrings, en } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const words = en.plugins.market;
const show = (props: MarketNoticeProps) => mount(h(LocaleProvider, null, h(MarketNotice, props)));
const line = () => document.querySelector("[data-market-notice]");
// A text action's visible word, without the brackets drawn round it for the eye only.
const word = (el: Element) => {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll("[aria-hidden='true']").forEach((hidden) => hidden.remove());
  return copy.textContent;
};
const actions = () => [...(line()?.querySelectorAll("button") ?? [])];
const buttons = () => actions().map(word);
const button = (label: string) => actions().find((b) => word(b) === label)!;
// The type-size utilities: an element carrying one sets its own rung instead of the line's.
const RUNG = /(^|\s)text-(xs|sm|base|lg|xl|\d?xl|\[[^\]]*\])(\s|$)/;

beforeEach(() => setActiveStrings(en));
afterEach(unmountAll);

describe("the market notice", () => {
  it("says the updates and what cannot run in one line, with Review updates and Dismiss", async () => {
    const onUpgrade = vi.fn();
    const onDismiss = vi.fn();
    await show({ upgradable: 1, unsatisfied: 1, onUpgrade, onDismiss });
    expect(document.querySelectorAll("[data-market-notice]")).toHaveLength(1);
    expect(line()!.textContent).toContain(
      `${en.todo.pluginUpdates(1)} · ${words.noticeUnsatisfied(1)}`,
    );
    expect(buttons()).toEqual([words.noticeUpgrade, en.todo.dismiss]);
    for (const action of actions()) {
      expect(action.getAttribute("aria-label")).not.toContain(words.noticeUnsatisfied(1));
      expect(action.getAttribute("aria-label")).toContain(en.todo.pluginUpdates(1));
    }
    await click(button(words.noticeUpgrade));
    expect(onUpgrade).toHaveBeenCalledOnce();
    await click(button(en.todo.dismiss));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("sets Update and Dismiss as text actions at the sentence's own size", async () => {
    await show({ upgradable: 4, unsatisfied: 0, onUpgrade: vi.fn(), onDismiss: vi.fn() });
    const sentence = en.todo.pluginUpdates(4);
    for (const action of actions()) {
      // A text action, not a boxed or link button: it takes the size of the text around it.
      expect(action.hasAttribute("data-text-action")).toBe(true);
      // Nothing between the line and the press picks a rung of its own, so the press inherits
      // the line's; the line itself is the one place a size is set.
      for (let el: Element | null = action; el !== null && el !== line(); el = el.parentElement) {
        expect(el.className).not.toMatch(RUNG);
      }
    }
    expect(line()!.className).toMatch(RUNG);
    expect(actions().map((a) => a.getAttribute("aria-label"))).toEqual([
      `${words.noticeUpgrade} · ${sentence}`,
      `${en.todo.dismiss} · ${sentence}`,
    ]);
  });

  it("only says what cannot run once the updates are dismissed", async () => {
    await show({ upgradable: 0, unsatisfied: 2, onUpgrade: vi.fn() });
    expect(line()!.textContent).toBe(words.noticeUnsatisfied(2));
    expect(buttons()).toEqual([]);
  });

  it("holds its actions while the batch runs", async () => {
    await show({
      upgradable: 3,
      unsatisfied: 0,
      busy: true,
      onUpgrade: vi.fn(),
      onDismiss: vi.fn(),
    });
    expect(button(words.noticeUpgrade).disabled).toBe(true);
    expect(button(en.todo.dismiss).disabled).toBe(true);
  });

  it("is absent with nothing waiting", async () => {
    await show({ upgradable: 0, unsatisfied: 0 });
    expect(line()).toBeNull();
  });
});
