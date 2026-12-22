// @vitest-environment jsdom
/**
 * The keys that answer a waiting approval while the focus is elsewhere (approval-keys.ts), on the
 * tool cards themselves, with Alt+Y and Alt+N:
 *
 * - Given a card in view and the focus in the message box, its buttons show the keys and a press
 *   answers it; the focus stays in the box, and typed letters answer nothing.
 * - Given a card that has just appeared, a press in its first half second answers nothing, and its
 *   keys do not show yet.
 * - Given several cards, only the first in view shows the keys and answers; after it is answered
 *   the next one takes them, but not the second press of a double one.
 * - Given the focus in a later card, that one answers.
 * - Given the card is out of view, a press brings it there and answers nothing.
 * - Given no card, the press is left to the browser.
 */
import { act, createElement as h } from "react";
import { toolCall } from "@prismshadow/amsp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ThemeProvider,
  approvalKey,
  createStreamModel,
  pushMessage,
  type PendingApproval,
  type ToolCallItem,
} from "@prismshadow/penguin-web/internal";
import { SessionToolCall } from "@prismshadow/penguin-library-session/web/chat/tool-call-card";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const onApprove = vi.fn(async (_id: string, _decision: "allow" | "deny") => {});
let outOfView: Element | null;

function Page({ waits }: { waits: string[] }) {
  const model = createStreamModel();
  const pending = new Map<string, PendingApproval>();
  for (const id of ["a", "b"]) {
    const call = toolCall({ name: "exec_command", arguments: `{"cmd":"${id}"}`, toolCallId: id });
    pushMessage(model, call);
    if (waits.includes(id)) pending.set(approvalKey([], id), { toolCall: call });
  }
  const ctx = { origin: [], pendingApprovals: pending, onApprove, taskRunning: true };
  return h(
    ThemeProvider,
    null,
    h("textarea"),
    model.items.map((item) =>
      h(
        "div",
        { key: item.id, "data-call": "" },
        h(SessionToolCall, { item: item as ToolCallItem, ctx }),
      ),
    ),
  );
}

const box = () => document.querySelector("textarea")!;
const card = (at: number) =>
  document
    .querySelectorAll("[data-call]")
    [at]!.querySelector<HTMLElement>("[data-slot=confirmation]")!;
/** The keys a card's buttons show now, Deny before Allow. */
const keysOf = (at: number) =>
  [...card(at).querySelectorAll("[data-slot=confirmation-action-key]:not([data-idle])")].map(
    (key) => key.textContent,
  );
async function press(code: string, init: KeyboardEventInit = { altKey: true }) {
  const event = new KeyboardEvent("keydown", {
    code,
    key: code.slice(3).toLowerCase(),
    bubbles: true,
    cancelable: true,
    ...init,
  });
  await act(async () => void document.activeElement!.dispatchEvent(event));
  return event.defaultPrevented;
}
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  outOfView = null;
  stubLocalStorage(memoryStorage());
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  // jsdom lays nothing out: every card reports itself, and what is seen is what was asked about.
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private seen: () => void) {}
      observe() {
        this.seen();
      }
      disconnect() {}
    },
  );
  let asked: Element | null = null;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    asked = this;
    return new DOMRect();
  });
  document.elementFromPoint = () => (outOfView?.contains(asked) ? null : asked);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(async () => {
  await unmountAll();
  onApprove.mockClear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the approval keys", () => {
  it("answer from the message box, which keeps the focus; typed letters do not", async () => {
    await mount(h(Page, { waits: ["a"] }));
    box().focus();
    await pass(500);
    expect(keysOf(0)).toEqual(["Alt+N", "Alt+Y"]);
    for (const code of ["KeyY", "KeyE", "KeyS"]) await press(code, {});
    expect(onApprove).not.toHaveBeenCalled();
    expect(await press("KeyN")).toBe(true);
    expect(onApprove.mock.calls).toEqual([["a", "deny", []]]);
    expect(document.activeElement).toBe(box());
  });

  it("answer nothing in a card's first half second", async () => {
    await mount(h(Page, { waits: ["a"] }));
    await pass(400);
    expect(keysOf(0)).toEqual([]);
    expect(await press("KeyY")).toBe(true);
    expect(onApprove).not.toHaveBeenCalled();
    await pass(100);
    await press("KeyY");
    expect(onApprove.mock.calls).toEqual([["a", "allow", []]]);
  });

  it("answer the first card, then the next, and never both with a double press", async () => {
    const page = await mount(h(Page, { waits: ["a", "b"] }));
    await pass(500);
    expect([keysOf(0).length, keysOf(1).length]).toEqual([2, 0]);
    await press("KeyY");
    await page.rerender(h(Page, { waits: ["b"] }));
    await press("KeyY");
    expect(onApprove.mock.calls).toEqual([["a", "allow", []]]);
    await pass(500);
    expect(keysOf(1).length).toBe(2);
    await press("KeyY");
    expect(onApprove.mock.calls.at(-1)).toEqual(["b", "allow", []]);
  });

  it("answer the card that holds the focus", async () => {
    await mount(h(Page, { waits: ["a", "b"] }));
    await act(async () => card(1).focus());
    await pass(500);
    expect([keysOf(0).length, keysOf(1).length]).toEqual([0, 2]);
    await press("KeyY");
    expect(onApprove.mock.calls).toEqual([["b", "allow", []]]);
  });

  it("bring a card that is out of view there, and answer nothing", async () => {
    outOfView = document.body;
    await mount(h(Page, { waits: ["a"] }));
    await pass(500);
    expect(keysOf(0)).toEqual([]);
    expect(await press("KeyY")).toBe(true);
    expect(vi.mocked(card(0).scrollIntoView).mock.contexts).toEqual([card(0)]);
    expect(onApprove).not.toHaveBeenCalled();
  });

  it("are the browser's while nothing waits", async () => {
    await mount(h(Page, { waits: [] }));
    box().focus();
    expect(await press("KeyY")).toBe(false);
  });
});
