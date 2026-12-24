// @vitest-environment jsdom
/**
 * The composer while the Session's context is being compacted.
 *
 * - Given an empty box, the button stops the compaction.
 * - Given a draft, the button and Enter both queue it, whatever the remembered mid-run send mode
 *   is, and the box is empty again; neither steers nor interrupts.
 * - The slash menu opens with what it offers while a Task runs: Skills, and no command that needs
 *   an idle Session.
 */
import { createElement as h, type ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { STEER_MODE_KEY } from "@prismshadow/penguin-library-session/web/chat/steer-mode";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { click, mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

type Props = ComponentProps<typeof ChatInput>;

const channels = () => ({
  onSend: vi.fn<Props["onSend"]>(async () => true),
  onSteer: vi.fn<NonNullable<Props["onSteer"]>>(async () => "queued"),
  onQueueFollowUp: vi.fn<NonNullable<Props["onQueueFollowUp"]>>(async () => true),
  onInterruptSend: vi.fn<NonNullable<Props["onInterruptSend"]>>(async () => true),
  onStop: vi.fn<Props["onStop"]>(async () => {}),
  onCompact: vi.fn<NonNullable<Props["onCompact"]>>(async () => {}),
});

let storage: Storage;

async function composer(extra: Partial<Props> = {}) {
  const calls = channels();
  const props = {
    status: "compacting",
    sessionId: "s-compacting",
    agents: [],
    skills: [{ name: "code-review", description: "Reviews a diff" }],
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    ...calls,
    ...extra,
  } as Props;
  await mount(
    h(
      MemoryRouter,
      { initialEntries: ["/"] },
      h(AuthProvider, null, h(SignedIn, null, h(LocaleProvider, null, h(ChatInput, props)))),
    ),
  );
  return calls;
}

const box = () => document.querySelector("textarea")!;
const button = (label: string) =>
  document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const pressEnter = () =>
  box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

beforeEach(() => {
  storage = memoryStorage();
  stubLocalStorage(storage);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  stubFetch(async ({ path }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    return apiError(404, "not_found");
  });
});

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

describe("while the context is being compacted", () => {
  it("stops the compaction from an empty box", async () => {
    const calls = await composer();
    await click(button(S.chat.stop)!);
    expect(calls.onStop).toHaveBeenCalledTimes(1);
  });

  it.each(["steer", "followup", "interrupt"])(
    "queues a draft with send mode %s, from the button and from Enter",
    async (mode) => {
      for (const send of [() => click(button(S.chat.followUpSend)!), pressEnter]) {
        storage.setItem(STEER_MODE_KEY, mode);
        const calls = await composer({ initialText: "and then the tests" });
        expect(button(S.chat.stop)).toBeNull();
        await send();
        await waitFor(() => box().value === "");
        expect(calls.onQueueFollowUp).toHaveBeenCalledTimes(1);
        expect(calls.onQueueFollowUp.mock.calls[0]![0]).toEqual([
          { type: "text", text: "and then the tests" },
        ]);
        for (const other of [calls.onSend, calls.onSteer, calls.onInterruptSend, calls.onStop]) {
          expect(other).not.toHaveBeenCalled();
        }
        await unmountAll();
      }
    },
  );

  it("offers Skills in the slash menu, and no command that needs an idle Session", async () => {
    await composer({ initialText: "/" });
    box().focus();
    box().setSelectionRange(1, 1);
    box().dispatchEvent(new Event("select", { bubbles: true }));
    await waitFor(() => document.body.textContent!.includes("/code-review"));
    expect(document.body.textContent).not.toContain("/compact");
    expect(document.body.textContent).not.toContain("/goal");
  });
});
