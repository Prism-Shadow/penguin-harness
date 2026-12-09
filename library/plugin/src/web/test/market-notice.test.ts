// @vitest-environment jsdom
/**
 * The market's one notice line under its header:
 * - updates waiting and plugins this build cannot fully run share one sentence;
 * - Update opens the bulk confirmation and Dismiss clears the update count, as text actions;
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
const buttons = () => [...(line()?.querySelectorAll("button") ?? [])].map((b) => b.textContent);
const button = (label: string) =>
  [...(line()?.querySelectorAll("button") ?? [])].find((b) => b.textContent === label)!;

beforeEach(() => setActiveStrings(en));
afterEach(unmountAll);

describe("the market notice", () => {
  it("says the updates and what cannot run in one line, with Update and Dismiss", async () => {
    const onUpgrade = vi.fn();
    const onDismiss = vi.fn();
    await show({ upgradable: 1, unsatisfied: 1, onUpgrade, onDismiss });
    expect(document.querySelectorAll("[data-market-notice]")).toHaveLength(1);
    expect(line()!.textContent).toContain(
      `${words.noticeUpgradable(1)} · ${words.noticeUnsatisfied(1)}`,
    );
    expect(buttons()).toEqual([words.noticeUpgrade, en.todo.dismiss]);
    await click(button(words.noticeUpgrade));
    expect(onUpgrade).toHaveBeenCalledOnce();
    await click(button(en.todo.dismiss));
    expect(onDismiss).toHaveBeenCalledOnce();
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
