/**
 * `?replies=plain` on a Session's messages and stream: what a terminal reads, which draws no
 * interface of a reply.
 *
 * - A reader that joins while a block is arriving gets its text from there on and never a tag,
 *   the part before from the messages.
 * - The transcript's replies come as text, and without the parameter as they were written.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  approvalDecision,
  assistantText,
  partialText,
  requestBegin,
  toolCall,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord, ApproveFn } from "@prismshadow/penguin-core";
import type { MessagesResponse } from "../src/api/types.js";
import { fakeSession, sessionRow, uniqueSessionId } from "./fixtures/session.js";
import {
  apiClient,
  createTestApp,
  provisionUser,
  waitFor,
  writeTraceFile,
  type TestApp,
} from "./helpers.js";

let t: TestApp;
let cookie: string;
beforeAll(async () => {
  t = await createTestApp();
  ({ cookie } = await provisionUser(t.app, "reader"));
});
afterAll(async () => {
  await t.cleanup();
});

const textOf = (record: AmspRecord): string => (record.payload as { text?: string }).text ?? "";
const isReply = (record: AmspRecord): boolean =>
  (record.payload as { type?: string }).type === "partial_text";

/** The records of an open stream until a reply stops. */
async function repliesUntilStop(res: Response): Promise<string> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text;
    buffer += decoder.decode(value, { stream: true });
    for (let end = buffer.indexOf("\n\n"); end >= 0; end = buffer.indexOf("\n\n")) {
      const frame = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (/^event:/m.test(frame)) continue;
      const record = JSON.parse(/^data: ?(.*)$/m.exec(frame)![1]!) as AmspRecord;
      if (!isReply(record)) continue;
      text += textOf(record);
      if ((record.payload as { event_type: string }).event_type === "stop") {
        await reader.cancel();
        return text;
      }
    }
  }
}

it("a reader that joins inside a block reads on without a tag", async () => {
  const sid = uniqueSessionId();
  const row = sessionRow(sid, {
    projectId: "reader-default_project",
    approvalMode: "always-ask",
  });
  t.deps.sessionsRepo.insert(row);
  const call = toolCall({ name: "exec_command", arguments: "{}", toolCallId: "tc-plain" });
  t.deps.manager.adopt(
    row,
    fakeSession(sid, {
      async *run(_input: AmspRecord[], opts: { approve: ApproveFn }) {
        yield requestBegin();
        yield partialText("start", "");
        yield partialText("delta", "Rain.\n<Card tit");
        yield call;
        yield approvalDecision(await opts.approve(call), "tc-plain");
        yield partialText("delta", 'le="Sky">\nSun.\n</Ca');
        yield partialText("delta", "rd>\nBye.");
        yield partialText("stop");
      },
    }),
  );
  await t.deps.manager.startTask(sid, [userText("go")]);
  await waitFor(() => t.deps.manager.pendingApprovalCount(sid) === 1);

  const api = apiClient(t.app, cookie);
  const stream = await api.get(`/api/sessions/${sid}/stream?replies=plain`);
  const before = (await (
    await api.get(`/api/sessions/${sid}/messages?live=run&replies=plain`)
  ).json()) as MessagesResponse;
  expect(before.live!.fragments.filter(isReply).map(textOf)).toEqual(["Rain.\n"]);

  t.deps.manager.decideApproval(sid, "tc-plain", "deny");
  expect(await repliesUntilStop(stream)).toBe(
    "\nSun.\n\nBye.\n\n(Part of this reply needs a plugin to be shown.)",
  );
});

it("the transcript's replies are text only for a reader that asks", async () => {
  const sid = uniqueSessionId();
  const row = sessionRow(sid, { projectId: "reader-default_project" });
  t.deps.sessionsRepo.insert(row);
  const reply = "Rain.\n<Card>\nSun.\n</Card>";
  await writeTraceFile(t.root, row.projectId, row.agentId, "2026-10-14", sid, 1, [
    userText("<Card>mine</Card>"),
    assistantText(reply),
  ]);
  const read = async (query: string) =>
    (
      (await (
        await apiClient(t.app, cookie).get(`/api/sessions/${sid}/messages${query}`)
      ).json()) as MessagesResponse
    ).messages.map(textOf);
  expect(await read("")).toEqual(["<Card>mine</Card>", reply]);
  expect(await read("?replies=plain")).toEqual(["<Card>mine</Card>", "Rain.\n\nSun.\n\n"]);
});
