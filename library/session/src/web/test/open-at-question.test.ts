// @vitest-environment jsdom
/**
 * When `/chat/<id>#question` moves the transcript, and when it no longer may.
 *
 * - Given an approval that waits, the visit goes to the end and then to the question, once: not
 *   again for the same entry, also when the page is drawn anew.
 * - Given nothing that waits, a question that is there within the first three seconds is shown. One
 *   that comes after them, or after the reader took the transcript in hand, leaves the place alone.
 * - Given a question that is answered before it was shown, the next one leaves the place alone.
 * - Given Project settings opened over the page, neither opening nor leaving it is a new visit.
 */
import { act, createElement as h, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { questionVisit, useOpenAtQuestion } from "../chat/open-at-question";

const { showQuestion } = vi.hoisted(() => ({ showQuestion: vi.fn(() => true) }));
vi.mock("../chat/approval-keys", () => ({ showQuestion }));

const toLatest = vi.fn();

function Transcript({ visit, waits }: { visit: string | null; waits: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useOpenAtQuestion({ visit, waits, scrollRef, resting: () => true, toLatest });
  return h("div", { ref: scrollRef, "data-transcript": "" });
}

const at = (key: string, search = "") => questionVisit({ hash: "#question", key, search });
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const moved = () => [toLatest.mock.calls.length, showQuestion.mock.calls.length];

beforeEach(() => {
  vi.useFakeTimers();
  showQuestion.mockReturnValue(true);
});
afterEach(async () => {
  await unmountAll();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("a visit to a conversation's question", () => {
  it("shows what waits, once", async () => {
    const page = await mount(h(Transcript, { visit: at("once"), waits: true }));
    await pass(100);
    expect(moved()).toEqual([1, 1]);
    await page.rerender(h(Transcript, { visit: at("once"), waits: false }));
    await page.rerender(h(Transcript, { visit: at("once"), waits: true }));
    await pass(100);
    await page.unmount();
    await mount(h(Transcript, { visit: at("once"), waits: true }));
    await pass(100);
    expect(moved()).toEqual([1, 1]);
    await mount(h(Transcript, { visit: at("once more"), waits: true }));
    await pass(100);
    expect(moved()).toEqual([2, 2]);
  });

  it("shows a question that is told a moment after the first read", async () => {
    const page = await mount(h(Transcript, { visit: at("a moment"), waits: false }));
    await pass(500);
    await page.rerender(h(Transcript, { visit: at("a moment"), waits: true }));
    await pass(100);
    expect(moved()).toEqual([1, 1]);
  });

  it("leaves the place alone when a question comes later", async () => {
    const page = await mount(h(Transcript, { visit: at("later"), waits: false }));
    await pass(3100);
    await page.rerender(h(Transcript, { visit: at("later"), waits: true }));
    await pass(100);
    expect(moved()).toEqual([0, 0]);
  });

  it("leaves the place alone once the reader scrolls", async () => {
    const page = await mount(h(Transcript, { visit: at("scrolls"), waits: false }));
    await act(async () => {
      page.container.querySelector("[data-transcript]")!.dispatchEvent(new Event("wheel"));
    });
    await page.rerender(h(Transcript, { visit: at("scrolls"), waits: true }));
    await pass(100);
    expect(moved()).toEqual([0, 0]);
  });

  it("is over when its question is answered under way", async () => {
    showQuestion.mockReturnValue(false);
    const page = await mount(h(Transcript, { visit: at("answered"), waits: true }));
    await pass(100);
    await page.rerender(h(Transcript, { visit: at("answered"), waits: false }));
    showQuestion.mockClear();
    await page.rerender(h(Transcript, { visit: at("answered"), waits: true }));
    await pass(100);
    expect(moved()).toEqual([1, 0]);
  });

  it("takes the settings over the page for no visit, nor the way back", async () => {
    const page = await mount(h(Transcript, { visit: at("page"), waits: true }));
    await pass(100);
    const settings = at("settings", "?projectSettings=general");
    expect(settings).toBeNull();
    await page.rerender(h(Transcript, { visit: settings, waits: true }));
    await pass(100);
    await page.rerender(h(Transcript, { visit: at("page"), waits: true }));
    await pass(100);
    expect(moved()).toEqual([1, 1]);
  });
});
