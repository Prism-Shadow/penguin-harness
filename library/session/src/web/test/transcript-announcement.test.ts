// @vitest-environment jsdom
/**
 * What a screen reader is told when an answer ends (use-transcript-announcement.ts).
 *
 * - Given a conversation is opened, when nothing has happened since, then nothing is said.
 * - Given an answer, when it ends, then it is said to be finished; when a restart or the person cut
 *   it short, then to be interrupted, and never to be finished.
 * - Given a call starts to wait, then the question of its card is said, once: also of the first, the
 *   second and the third of a run, which all arrive in the same Map, and of one that is there first.
 * - Given the request failed, then nothing is said here: the failure's own notice is an alert.
 */
import { createElement } from "react";
import { toolCall } from "@prismshadow/amsp";
import { afterEach, expect, it } from "vitest";
import { useTranscriptAnnouncement } from "@prismshadow/penguin-library-session/web/chat/use-transcript-announcement";
import { S } from "@prismshadow/penguin-web/internal";
import type { ChatItem, PendingApproval } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const NONE = new Map<string, PendingApproval>();
const stats = (id: number): ChatItem => ({
  kind: "task_stats",
  id,
  stats: null,
  assistantText: "",
});
const answer: ChatItem = { kind: "assistant_text", id: 2, text: "Half of it", streaming: false };

function Said({ items, waits = NONE }: { items: ChatItem[]; waits?: typeof NONE }) {
  return useTranscriptAnnouncement(items, waits, true);
}

afterEach(unmountAll);

it.each<[string, ChatItem[], () => string]>([
  ["finished", [answer], () => S.chat.announceReplyDone],
  [
    "interrupted",
    [answer, { kind: "abort", id: 3, errorCode: "server_shutdown" }],
    () => S.chat.announceReplyCut,
  ],
  [
    "failed, which its own notice says",
    [{ kind: "llm_error", id: 3, errorCode: "auth" }],
    () => "",
  ],
])("an answer that ends %s", async (_, end, says) => {
  const before = [stats(1)];
  const page = await mount(createElement(Said, { items: before }));
  expect(page.container.textContent).toBe("");
  await page.rerender(createElement(Said, { items: [...before, ...end, stats(4)] }));
  expect(page.container.textContent).toBe(says());
});

it("each call that starts to wait, in the words of its card", async () => {
  const waits = new Map<string, PendingApproval>();
  const draw = () => createElement(Said, { items: [], waits });
  const page = await mount(draw());
  const ask = async (key: string, id: string, name: string, args: object) => {
    const call = toolCall({ name, arguments: JSON.stringify(args), toolCallId: key });
    waits.set(key, { id, toolCall: call });
    await page.rerender(draw());
    return page.container.textContent;
  };
  const run = S.chat.announceApproval(S.chat.approvalAsk.tool.exec_command!);
  const [before, after] = S.chat.approvalAsk.file.write_file!;
  expect(await ask("a", "1", "exec_command", { cmd: "ls" })).toBe(run);
  // The same words again still change the region.
  expect(await ask("b", "2", "exec_command", { cmd: "pwd" })).toBe(`${run}\u00a0`);
  expect(await ask("c", "3", "write_file", { file_path: "/w/plan.md", content: "x" })).toBe(
    S.chat.announceApproval(`${before}plan.md${after}`),
  );
  // One that is answered says nothing, and one asked again is said again.
  waits.delete("b");
  await page.rerender(draw());
  expect(page.container.textContent).toContain("plan.md");
  expect(await ask("a", "4", "exec_command", { cmd: "ls" })).toBe(run);
});

it("a call that waits already as the transcript mounts", async () => {
  const call = toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "a" });
  const waits = new Map<string, PendingApproval>([["a", { id: "1", toolCall: call }]]);
  const page = await mount(createElement(Said, { items: [], waits }));
  expect(page.container.textContent).toBe(
    S.chat.announceApproval(S.chat.approvalAsk.tool.exec_command!),
  );
});
