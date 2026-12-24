// @vitest-environment jsdom
/**
 * Goal mode in New chat (body/draft-view.tsx): it is part of the draft, with its budget.
 *
 * - Given goal mode with a budget and nothing typed, when the page is left and opened again, then
 *   both are there; the same without a budget, and in a draft kept in the sidebar.
 * - When it is switched off, then it is off on the return.
 * - When the "New chat" button starts anew with nothing typed, then it is off, as the folder is
 *   the Project's again.
 * - Given the text was rubbed out and goal mode stayed, when the same words are typed again on another
 *   device, then the box shows them, in goal mode; also when it hears of both at once.
 * - Given the goal was sent and words typed since stay in the draft, then those start in no goal.
 */
import { act } from "react";
import { afterEach, expect, it } from "vitest";
import {
  draftKey,
  loadDraft,
  parseDraft,
  saveDraft,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import {
  getDraftSession,
  parkActiveDraft,
} from "@prismshadow/penguin-library-session/web/chat/draft-sessions";
import { prepareNewChatDraft } from "@prismshadow/penguin-library-session/web/chat/new-chat";
import { takeSentFromDraft } from "@prismshadow/penguin-library-session/web/chat/sent-draft";
import { S } from "@prismshadow/penguin-web/internal";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  hasButton,
  run,
  type,
  unmountAll,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  PROJECT_ID,
  draftWorld,
  mountDraft,
} from "@prismshadow/penguin-web/test-helpers/draft-world";

const USER = ADMIN_ME.user.userId;
const NEW_CHAT = draftKey(USER, PROJECT_ID);
const stored = () => loadDraft(NEW_CHAT).goal;

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

/** New chat opened, in goal mode as the draft says. */
async function open() {
  draftWorld();
  await mountDraft();
  await waitForMotion(() => hasButton(S.chat.goalRemove));
}

it("keeps goal mode and its budget while nothing is typed", async () => {
  saveDraft(NEW_CHAT, { goal: true });
  await open();
  await click(button(S.chat.goalBudgetUnlimited));
  const field = document.querySelector<HTMLInputElement>("#goal-budget-input")!;
  await type(field, "500k");
  await act(async () => {
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await waitForMotion(() => hasButton(S.chat.goalBudgetValue("500k")));
  expect(stored()).toEqual({ budget: "500k" });

  await unmountAll();
  await open();
  expect(hasButton(S.chat.goalBudgetValue("500k"))).toBe(true);
  expect(stored()).toEqual({ budget: "500k" });

  await click(button(S.chat.goalRemove));
  expect(hasButton(S.chat.goalRemove)).toBe(false);
  expect(stored()).toBeUndefined();
});

it("keeps goal mode without a budget", async () => {
  saveDraft(NEW_CHAT, { goal: true });
  await open();
  await unmountAll();
  expect(stored()).toBe(true);
});

it("goes to the sidebar with a written draft, and not into the next New chat", () => {
  saveDraft(NEW_CHAT, { text: "Ship it", goal: { budget: "500k" } });
  const id = parkActiveDraft(USER, PROJECT_ID)!;
  expect(getDraftSession(USER, PROJECT_ID, id)?.draft.goal).toEqual({ budget: "500k" });
  expect(stored()).toBeUndefined();

  saveDraft(NEW_CHAT, { workspace: "/srv/app", goal: { budget: "500k" } });
  prepareNewChatDraft(USER, PROJECT_ID);
  expect(loadDraft(NEW_CHAT)).toEqual({});
});

it.each([true, false])(
  "shows the same words typed again elsewhere once the text was rubbed out (here: %s)",
  async (isHere) => {
    const goal = { budget: "500k" };
    saveDraft(NEW_CHAT, { id: "one", text: "mine phone", goal, v: { laptop: 2, phone: 2 } });
    await open();
    const box = document.querySelector("textarea")!;
    expect(box.value).toBe("mine phone");
    if (isHere) {
      await type(box, "");
      window.dispatchEvent(new Event("pagehide"));
      expect(loadDraft(NEW_CHAT)).toMatchObject({ goal });
      expect(loadDraft(NEW_CHAT).text ?? "").toBe("");
    }
    await run(() => {
      const oldValue = localStorage.getItem(NEW_CHAT)!;
      const known = JSON.parse(oldValue) as { v: Record<string, number> };
      const newValue = JSON.stringify({ ...known, text: "mine", v: { ...known.v, phone: 4 } });
      localStorage.setItem(NEW_CHAT, newValue);
      window.dispatchEvent(new StorageEvent("storage", { key: NEW_CHAT, oldValue, newValue }));
    });
    expect(box.value).toBe("mine");
    expect(loadDraft(NEW_CHAT)).toMatchObject({ text: "mine", goal });
    expect(hasButton(S.chat.goalBudgetValue("500k"))).toBe(true);
  },
);

it("ends with the goal that was sent, not with another message", () => {
  const goal = { budget: "500k" };
  for (const [went, left] of [
    [{ goal: true as const }, undefined],
    [{}, goal],
  ] as const) {
    const sending = { sentAt: "2026-12-24T00:00:00Z", text: "Ship it", ...went };
    saveDraft(NEW_CHAT, { text: "Ship it, and then rest", goal, sending });
    expect(takeSentFromDraft(USER, PROJECT_ID, undefined, sending)).toBe(true);
    expect(loadDraft(NEW_CHAT).text).toBe(", and then rest");
    expect(stored()).toEqual(left);
  }
});

it("reads goal mode with a budget, without one, and nothing else", () => {
  expect(parseDraft('{"goal":{"budget":"2m"}}').goal).toEqual({ budget: "2m" });
  expect(parseDraft('{"goal":true}').goal).toBe(true);
  expect(parseDraft('{"goal":{"budget":5}}').goal).toBeUndefined();
  expect(parseDraft('{"goal":null}').goal).toBeUndefined();
});
