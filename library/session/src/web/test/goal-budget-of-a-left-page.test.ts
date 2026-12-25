// @vitest-environment jsdom
/**
 * The goal's token budget, whose field is open as its page is left (chat-input.tsx).
 *
 * Given a budget of 500k and its field open:
 * - when the page is left by Back or ⌘K, whatever the field holds, then the budget is 500k still,
 *   the field is closed on the return, and the keyboard was handed to nobody;
 * - the same when a press in the command palette, over the page, leads away;
 * - when a press beside the field leaves the page, then a finished value counts, as with any press
 *   beside it, and an emptied field does not turn the budget into "unlimited";
 * - when a press beside the field saves another budget, then the chip keeps its text, and so its
 *   place, until the button is released: the x that was pressed ends goal mode;
 * - when that press sends the goal or ends goal mode, then the page's leaving brings no limit back;
 * - when the page stays, then Enter and a press beside it save, the empty field too. (Escape, which
 *   saves nothing: packages/web/e2e/layout.spec.mjs.)
 */
import { act, createElement as h, type ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PageOverlays, PageOverlaysProvider } from "@prismshadow/penguin-kit";
import {
  AuthProvider,
  LocaleProvider,
  PageIdentity,
  goAhead,
  type OpenPage,
} from "@prismshadow/penguin-web/internal";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { resetAllSessionUiSnapshots } from "@prismshadow/penguin-library-session/web/chat/session-ui-state";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  click,
  mount,
  settle,
  type,
  unmountAll,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

beforeEach(() => {
  stubLocalStorage();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  stubFetch(({ path }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    return apiError(404, "not_found");
  });
});
afterEach(async () => {
  await act(async () => goAhead(null));
  await unmountAll();
  resetAllSessionUiSnapshots();
});

const field = () => document.querySelector<HTMLInputElement>("#goal-budget-input");
const budget = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === name);
const press = (on: Element, key: string) =>
  act(async () => {
    on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });

/** A press beside the field: the mouse going down takes the keyboard along, then comes the click. */
const pressBeside = async (id: "elsewhere" | "beside") => {
  const button = document.querySelector<HTMLElement>(`#${id}`)!;
  await act(async () => button.focus());
  await click(button);
};

/** A goal of 500k whose field is open and holds `words`. */
async function open(words: string, extra: Partial<ComponentProps<typeof ChatInput>> = {}) {
  const overlays = new PageOverlays();
  const props = {
    status: "idle",
    sessionId: "here",
    agents: [],
    skills: [],
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    initialGoal: true,
    onSend: async () => true,
    onStop: async () => {},
    ...extra,
  } as unknown as ComponentProps<typeof ChatInput>;
  const page: OpenPage = { id: "chat:here", kind: "session", title: "Here", path: "/chat/here" };
  const input = h(
    PageIdentity.Provider,
    { value: page },
    h(PageOverlaysProvider, { value: overlays }, h(ChatInput, props)),
  );
  // Stands for the sidebar: a press beside the field that leads to another conversation.
  const elsewhere = h(
    "button",
    { id: "elsewhere", onClick: () => goAhead({ session: "there" }) },
    "x",
  );
  const beside = h("button", { id: "beside" }, "y");
  const palette = h("div", { "data-slot": "dialog-content" }, h("button", { id: "entry" }, "z"));
  const app = h(SignedIn, null, h(LocaleProvider, null, input, elsewhere, beside, palette));
  await mount(h(MemoryRouter, null, h(AuthProvider, null, app)));
  await waitForMotion(() => budget("Budget unlimited") !== undefined);
  await click(budget("Budget unlimited")!);
  await type(field()!, "500k");
  await press(field()!, "Enter");
  await waitForMotion(() => budget("Budget 500k") !== undefined && field() === null);
  await click(budget("Budget 500k")!);
  await type(field()!, words);
  return overlays;
}
const leaveAndReturn = async (overlays: PageOverlays) => {
  await act(async () => overlays.move("left"));
  await act(async () => overlays.move("away"));
  await settle();
  const holder = document.activeElement;
  await act(async () => goAhead(null));
  await act(async () => overlays.move("here"));
  await settle();
  return holder;
};

for (const words of ["", "5", "abc"])
  it(`keeps the budget when the page is left with "${words}" in the field`, async () => {
    const holder = await leaveAndReturn(await open(words));
    expect(holder?.tagName).not.toBe("TEXTAREA");
    await waitForMotion(() => field() === null);
    expect(budget("Budget 500k")).toBeDefined();
  });

it("keeps the budget when a press in the command palette leaves the page", async () => {
  const overlays = await open("5");
  await click(document.querySelector("#entry")!);
  await leaveAndReturn(overlays);
  await waitForMotion(() => field() === null);
  expect(budget("Budget 500k")).toBeDefined();
});

for (const [words, after] of [
  ["", "Budget 500k"],
  ["750k", "Budget 750k"],
] as const)
  it(`a press on another conversation with "${words}" in the field: ${after}`, async () => {
    const overlays = await open(words);
    await pressBeside("elsewhere");
    await leaveAndReturn(overlays);
    await waitForMotion(() => field() === null);
    expect(budget(after)).toBeDefined();
  });

for (const by of ["Send", "Exit goal mode"])
  it(`brings no limit back once "${by}" was pressed beside the emptied field`, async () => {
    const onGoalChange = vi.fn();
    // Sent, and the page is left before the answer is in.
    const onSend = vi.fn(() => new Promise<boolean>(() => {}));
    const overlays = await open("", { initialText: "Ship it", onGoalChange, onSend });
    const button = budget(by)!;
    await act(async () => button.focus());
    onGoalChange.mockClear();
    await click(button);
    expect(onSend).toHaveBeenCalledTimes(by === "Send" ? 1 : 0);
    await leaveAndReturn(overlays);
    expect(onGoalChange).not.toHaveBeenCalledWith({ budget: "500k" });
    expect(budget("Budget 500k")).toBeUndefined();
  });

it("saves by Enter and by a press beside it, the empty field too", async () => {
  await open("750k");
  await press(field()!, "Enter");
  await waitForMotion(() => field() === null);
  await click(budget("Budget 750k")!);
  await type(field()!, "");
  await pressBeside("beside");
  await waitForMotion(() => field() === null);
  await settle();
  expect(budget("Budget unlimited")).toBeDefined();
});

it("keeps the chip's text until a press beside the field is released", async () => {
  await open("5");
  const remove = budget("Exit goal mode")!;
  const chip = () => remove.parentElement!.textContent;
  const mouse = (type: string) =>
    act(async () => {
      remove.dispatchEvent(new MouseEvent(type, { bubbles: true }));
      if (type === "pointerdown") remove.focus();
    });
  await mouse("pointerdown");
  await waitForMotion(() => budget("Budget 5") !== undefined);
  expect(chip()).toContain("Budget 500k");
  await mouse("pointerup");
  await waitForMotion(() => /Budget 5$/.test(chip() ?? ""));
  await click(remove);
  expect(budget("Exit goal mode")).toBeUndefined();
});
