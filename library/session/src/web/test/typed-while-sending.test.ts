// @vitest-environment jsdom
/**
 * What is typed while a message is on its way (chat-input.tsx), in the composer of a conversation
 * whose Agent is working.
 *
 * - Given a message sent as steering, or into the queue, and more typed before the server has
 *   answered, only the sent words leave the box. The rest stays and is stored as the draft.
 * - Given steering that came too late and goes into the queue instead, what was typed since stays.
 * - Given nothing typed meanwhile, the box is empty and no draft is stored.
 * - Given a message the server refused, the box keeps everything.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import type { ComponentProps } from "react";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/older-chat-input";
import { STEER_MODE_KEY } from "@prismshadow/penguin-library-session/web/chat/steer-mode";
import { AuthProvider, LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import {
  button,
  click,
  mount,
  settle,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

const box = () => document.querySelector("textarea")!;

/** The composer beside a working Agent; `answer` ends the one send that is on its way. */
async function besideARun(mode: "steer" | "followup") {
  let answer!: (went: boolean | "too late") => void;
  const onItsWay = new Promise<boolean | "too late">((resolve) => (answer = resolve));
  const queued = vi.fn(async (_input: unknown) => (await onItsWay) !== false);
  localStorage.setItem(STEER_MODE_KEY, mode);
  const onTextChange = vi.fn();
  const props = {
    status: "running",
    onSend: () => onItsWay,
    onSteer: async () => {
      const went = await onItsWay;
      return went === "too late" ? "not_running" : went ? "queued" : "failed";
    },
    onQueueFollowUp: queued,
    onStop: async () => {},
    modelRef: null,
    contextNow: 0,
    vision: true,
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    sandbox: {},
    onChangePermission: () => {},
    modeSaving: false,
    agents: [],
    machineId: null,
    skills: [],
    onTextChange,
  } as unknown as ComponentProps<typeof ChatInput>;
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  stubFetch((request) =>
    request.path === "/api/me"
      ? json(ADMIN_ME)
      : request.path === "/api/me/prefs"
        ? json({ prefs: {} })
        : apiError(404, "not_found"),
  );
  await mount(h(LocaleProvider, null, h(AuthProvider, null, h(ChatInput, props))));
  await waitFor(() => document.querySelector("textarea") !== null);
  return {
    queued,
    stored: () => onTextChange.mock.lastCall?.[0] as string | undefined,
    forget: () => onTextChange.mockClear(),
    settleWith: async (went: boolean | "too late") => {
      await act(async () => answer(went));
      await settle();
    },
  };
}

describe("what is typed while a message is on its way", () => {
  for (const mode of ["steer", "followup"] as const) {
    const name = () => (mode === "steer" ? S.chat.steerSend : S.chat.followUpSend);

    it(`stays in the box when the message has gone (${mode})`, async () => {
      const run = await besideARun(mode);
      await type(box(), "the first words");
      await click(button(name()));
      await type(box(), "the first words and more");
      await run.settleWith(true);
      expect(box().value).toBe("and more");
      expect(run.stored()).toBe("and more");
    });
  }

  it("stays when steering came too late and the message goes into the queue", async () => {
    const run = await besideARun("steer");
    await type(box(), "the first words");
    await click(button(S.chat.steerSend));
    await type(box(), "the first words and more");
    await run.settleWith("too late");
    expect(run.queued).toHaveBeenCalledTimes(1);
    expect(run.queued.mock.calls[0]![0]).toEqual([{ type: "text", text: "the first words" }]);
    expect(box().value).toBe("and more");
    expect(run.stored()).toBe("and more");
  });

  it("leaves an empty box and no draft when there is none", async () => {
    const run = await besideARun("steer");
    await type(box(), "the first words");
    await click(button(S.chat.steerSend));
    run.forget();
    await run.settleWith(true);
    expect(box().value).toBe("");
    expect(run.stored()).toBeUndefined();
  });

  it("stays behind a message that was refused", async () => {
    const run = await besideARun("steer");
    await type(box(), "the first words");
    await click(button(S.chat.steerSend));
    await type(box(), "the first words and more");
    await run.settleWith(false);
    expect(box().value).toBe("the first words and more");
  });
});
