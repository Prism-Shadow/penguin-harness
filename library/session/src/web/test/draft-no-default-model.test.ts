// @vitest-environment jsdom
/**
 * The new-chat page of a Project with models but no default model (features/chat/draft-view.tsx):
 * an attention band at the top of the composer card says so, the start page's version line stays,
 * and Send waits until the chat has a model.
 *
 * - Given an owner, and no model chosen for the chat, the notice reads 「还没有默认模型」 with one
 *   button, 「设置默认模型」, that asks for the 「默认模型」 dialog; Send stays off with text typed.
 * - Given a member, the notice tells them to ask an owner and offers no button.
 * - Given a default model set while the page is open, the notice goes and Send comes on.
 * - Given a model chosen for this chat earlier, there is no notice and Send is on.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ModelsResponse } from "@prismshadow/penguin-server/api";
import { S, onDefaultModelsRequest } from "@prismshadow/penguin-web/internal";
import { dispatchChatDefaultsChanged } from "@prismshadow/penguin-library-session/web/chat";
import { draftKey, saveDraft } from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  hasButton,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  MODELS,
  PROJECT_ID,
  draftWorld,
  mountDraft,
} from "@prismshadow/penguin-web/test-helpers/draft-world";

import { socketWorld } from "@prismshadow/penguin-web/test-helpers/api-socket-world";
import { overrideApiSocket } from "@prismshadow/penguin-web/test/socket-stand-in";

beforeEach(() => {
  overrideApiSocket({
    stream: (...args) =>
      socketWorld.apiSocket.stream(...(args as Parameters<typeof socketWorld.apiSocket.stream>)),
    report: () => ({
      state: "open",
      lastFrameAgoMs: 0,
      pendingCalls: [],
      streams: socketWorld.streams.map((stream) => stream.path),
    }),
    identityIs: () => undefined,
    identityChanged: () => undefined,
  });
});

/** The Project's model table with its one model and no default. */
const NO_DEFAULT = { ...MODELS, defaultModel: undefined } as unknown as ModelsResponse;
const M1 = { provider: "custom", modelId: "m-1" };

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  sessionStorage.clear();
});

const composer = () => document.querySelector("textarea");
const send = () => button(S.chat.send);
/** The no-default notice, by what it says. */
const notice = () =>
  [...document.querySelectorAll('[role="status"]')].find((el) =>
    el.textContent?.includes(S.defaultModels.composerNone),
  );

/** The start page's version line under the logo, which stays while the notice shows. */
const versionLine = () => document.querySelector('[data-slot="version"]');

/** The draft page, mounted and loaded, with `text` typed. */
async function draftWith(text: string) {
  await mountDraft();
  await waitFor(() => composer() !== null && hasButton(S.chat.send), 40);
  await type(composer()!, text);
}

describe("a new chat in a Project with no default model", () => {
  it("shows the owner the notice and its button, which asks for the dialog, and keeps Send off", async () => {
    draftWorld({ models: NO_DEFAULT });
    let requests = 0;
    const stop = onDefaultModelsRequest(() => {
      requests += 1;
    });
    try {
      await draftWith("Hello");
      await waitFor(() => notice() !== undefined, 40);

      expect(notice()!.textContent).toContain(S.defaultModels.composerNone);
      expect(notice()!.textContent).not.toContain(S.defaultModels.composerNoneMember);
      // The composer's own top band, not a card of its own beside the logo.
      expect(notice()!.closest('[data-slot="composer"]')).not.toBeNull();
      expect(versionLine()).not.toBeNull();
      expect(send().disabled).toBe(true);

      await click(button(S.defaultModels.composerAction));
      expect(requests).toBe(1);
    } finally {
      stop();
    }
  });

  it("tells a member to ask an owner, with no button", async () => {
    draftWorld({ models: NO_DEFAULT, role: "member" });
    await draftWith("Hello");
    await waitFor(() => notice() !== undefined, 40);

    expect(notice()!.textContent).toContain(S.defaultModels.composerNoneMember);
    expect(hasButton(S.defaultModels.composerAction)).toBe(false);
    expect(send().disabled).toBe(true);
  });

  it("drops the notice and turns Send on once a default model is set", async () => {
    draftWorld({ models: NO_DEFAULT });
    await draftWith("Hello");
    await waitFor(() => notice() !== undefined, 40);

    await run(() => dispatchChatDefaultsChanged({ projectId: PROJECT_ID, defaultModel: M1 }));
    await waitFor(() => notice() === undefined && !send().disabled, 40);

    expect(notice()).toBeUndefined();
    expect(send().disabled).toBe(false);
  });

  it("shows no notice when a model was chosen for this chat", async () => {
    draftWorld({ models: NO_DEFAULT });
    saveDraft(draftKey(ADMIN_ME.user.userId, PROJECT_ID), { modelRef: M1 });
    await draftWith("Hello");
    await waitFor(() => !send().disabled, 40);

    expect(notice()).toBeUndefined();
  });
});
