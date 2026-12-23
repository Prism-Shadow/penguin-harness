// @vitest-environment jsdom
/**
 * What a screen reader is told when an answer ends (use-transcript-announcement.ts).
 *
 * - Given a conversation is opened, when nothing has happened since, then nothing is said.
 * - Given an answer, when it ends, then it is said to be finished; when a restart or the person cut
 *   it short, then to be interrupted, and never to be finished.
 * - Given the request failed, then nothing is said here: the failure's own notice is an alert.
 */
import { createElement } from "react";
import { afterEach, expect, it } from "vitest";
import { useTranscriptAnnouncement } from "@prismshadow/penguin-library-session/web/chat/use-transcript-announcement";
import { S } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const NONE = new Map();
const stats = (id: number): ChatItem => ({
  kind: "task_stats",
  id,
  stats: null,
  assistantText: "",
});
const answer: ChatItem = { kind: "assistant_text", id: 2, text: "Half of it", streaming: false };

function Said({ items }: { items: ChatItem[] }) {
  return useTranscriptAnnouncement(items, NONE, true);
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
