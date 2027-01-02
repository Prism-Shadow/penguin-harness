// @vitest-environment jsdom
/**
 * A model chosen on the card of a failed request (session/use-resend-on-switch.ts): choosing is all
 * the person has to do.
 *
 * - Given the switch runs, when the conversation is on the chosen model and idle, then the message
 *   goes out, once, and not before.
 * - Given the switch was stopped, another message was sent meanwhile, or another conversation came
 *   to the front, then nothing goes out by itself, then or later.
 * - Given nobody chose a model on the card, when the model changes, then nothing goes out.
 */
import { act, createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useResendOnSwitch } from "@prismshadow/penguin-library-session/web/chat/session/use-resend-on-switch";
import { createStreamModel } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const from = { provider: "deepseek", modelId: "deepseek-chat" };
const to = { provider: "anthropic", modelId: "claude-haiku" };
const failure: ChatItem = { kind: "llm_error", id: 1, errorCode: "denied", model: from };
const compaction = (over: object): ChatItem => ({
  kind: "compaction",
  id: 2,
  reason: "manual",
  mode: "summarize",
  running: false,
  status: "completed",
  ...over,
});
const change: ChatItem = { kind: "model_change", id: 3, from, to };

const resend = vi.fn(async () => {});
const model = createStreamModel();
let choose: () => void;
let show: (now: { items?: ChatItem[]; idle?: boolean; session?: string }) => Promise<void>;

function Chat({ session, idle, version }: { session: string; idle: boolean; version: number }) {
  const stream = { model, version, taskState: idle ? ("idle" as const) : ("compacting" as const) };
  const resendOn = useResendOnSwitch(session, stream, resend);
  choose = () => resendOn(to);
  return null;
}

async function open(): Promise<void> {
  let state = { session: "s-1", idle: true, version: 0 };
  model.items = [failure];
  const page = await mount(createElement(Chat, state));
  show = async ({ items, idle, session }) => {
    model.items = items ?? model.items;
    state = {
      session: session ?? state.session,
      idle: idle ?? state.idle,
      version: state.version + 1,
    };
    await page.rerender(createElement(Chat, state));
  };
}

afterEach(async () => {
  await unmountAll();
  resend.mockClear();
});

it("sends the message once the conversation is on the chosen model", async () => {
  await open();
  await act(async () => choose());
  await show({}); // accepted, and not yet begun
  await show({ idle: false, items: [failure, compaction({ running: true, status: undefined })] });
  await show({ items: [failure, compaction({}), change] });
  expect(resend).not.toHaveBeenCalled();
  await show({ idle: true });
  expect(resend).toHaveBeenCalledOnce();
  await show({});
  expect(resend).toHaveBeenCalledOnce();
});

it.each<[string, () => Promise<void>]>([
  ["the switch was stopped", () => show({ items: [failure, compaction({ status: "aborted" })] })],
  [
    "another message was sent",
    () =>
      show({
        items: [failure, { kind: "assistant_text", id: 9, text: "Done.", streaming: false }],
      }),
  ],
  ["another conversation came to the front", () => show({ session: "s-2" })],
])("sends nothing when %s", async (_, happens) => {
  await open();
  await act(async () => choose());
  await happens();
  await show({ session: "s-1", items: [failure, change] });
  expect(resend).not.toHaveBeenCalled();
});

it("sends nothing by itself when the model was changed elsewhere", async () => {
  await open();
  await show({ items: [failure, change] });
  expect(resend).not.toHaveBeenCalled();
});
