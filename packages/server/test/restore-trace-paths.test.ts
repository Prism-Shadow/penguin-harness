/**
 * Traces written before a restore (PRFC-0049) keep the old computer's paths — a Trace is never
 * rewritten — and every place that opens such a path finds it where the restore put it.
 *
 * - A conversation forked after the restore attaches its own copies of the pictures and files
 *   the person attached on the old computer, and they open.
 * - A Session found only by its Trace is indexed in the Workspace the restore put in place.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assistantText,
  flavorOf,
  modelVisiblePath,
  RESTORED_FROM_FILE,
  requestBegin,
  requestEnd,
  scratchpadDir,
  sessionMeta,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord, SessionMetaPayload } from "@prismshadow/penguin-core";
import type { MessagesResponse, SessionForkResponse, SessionsResponse } from "../src/api/types.js";
import { apiClient, createTestApp, loginAdmin, writeTraceFile } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT = "default_project";
const AGENT = "default_agent";
const SID = "session-2026-12-01-09-00-00-aabbcc07";
const OLD_ROOT = "/old-computer/alice/.penguin/data";
const OLD_WORKSPACE = "/old-computer/alice/code/site";

describe("paths a Trace recorded before a restore", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let workspace: string;

  beforeEach(async () => {
    t = await createTestApp();
    api = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    workspace = path.join(t.root, "bob", "code", "site");
    await fs.mkdir(workspace, { recursive: true });
    // What the restore records of itself: the old data root and the Workspace, mapped here.
    await fs.writeFile(
      path.join(t.root, RESTORED_FROM_FILE),
      JSON.stringify({
        restores: [
          {
            at: "2026-12-14T09:30:00.000Z",
            from: "posix",
            to: flavorOf(process.platform),
            moves: [
              { from: OLD_ROOT, to: t.root },
              { from: OLD_WORKSPACE, to: workspace },
            ],
          },
        ],
      }),
    );
  });
  afterEach(async () => {
    await t.cleanup();
  });

  const oldScratchpad = `${OLD_ROOT}/projects/${PROJECT}/agents/${AGENT}/scratchpad/${SID}`;
  const meta: SessionMetaPayload = {
    session_id: SID,
    provider: "custom",
    model_id: "restored-model",
    model_context_window: 10_000,
    system_prompt: `App Data Dir: ${OLD_ROOT}/projects/${PROJECT}`,
    agent_state: `${OLD_ROOT}/projects/${PROJECT}/agents/${AGENT}/agent_state`,
    workspace: OLD_WORKSPACE,
    source: "user",
  };

  /** The Trace as the old computer wrote it: the person attached a picture and a file. */
  async function oldComputerTrace(): Promise<AmspRecord[]> {
    const records = [
      sessionMeta(meta),
      userText(
        [
          "look at these",
          `[attached image: ${oldScratchpad}/photo.png]`,
          `[attached file: ${oldScratchpad}/report.txt]`,
        ].join("\n"),
      ),
      requestBegin(),
      assistantText("Seen them."),
      requestEnd("completed"),
    ];
    await writeTraceFile(t.root, PROJECT, AGENT, "2026-12-01", SID, 1, records);
    return records;
  }

  it("a fork attaches its own copies of what was attached on the old computer, and they open", async () => {
    await oldComputerTrace();
    const scratch = path.join(scratchpadDir(t.root, PROJECT, AGENT), SID);
    await fs.mkdir(scratch, { recursive: true });
    const image = Buffer.from("89504e470d0a1a0a", "hex");
    await fs.writeFile(path.join(scratch, "photo.png"), image);
    await fs.writeFile(path.join(scratch, "report.txt"), "the report");
    t.deps.sessionsRepo.insert({
      sessionId: SID,
      projectId: PROJECT,
      agentId: AGENT,
      provider: "custom",
      modelId: "restored-model",
      workspace,
      approvalMode: "always-ask",
      title: "The site",
      client: "web",
      hasTrace: true,
      lastActiveAt: "2026-12-01T09:01:00.000Z",
      createdAt: "2026-12-01T09:00:00.000Z",
    });

    const history = (await (
      await api.get(`/api/sessions/${SID}/messages`)
    ).json()) as MessagesResponse;
    const answer = history.messages.find(
      (m) => (m.payload as { text?: string }).text === "Seen them.",
    );
    const res = await api.post(`/api/sessions/${SID}/fork`, { position: answer!.tracePosition });
    expect(res.status).toBe(201);
    const fork = ((await res.json()) as SessionForkResponse).session.sessionId;

    const forked = (await (
      await api.get(`/api/sessions/${fork}/messages`)
    ).json()) as MessagesResponse;
    const asked = forked.messages
      .map((m) => (m.payload as { text?: string }).text)
      .find((text) => text?.startsWith("look at these"))!;
    const forkScratch = modelVisiblePath(path.join(scratchpadDir(t.root, PROJECT, AGENT), fork));
    expect(asked).toContain(`[attached image: ${forkScratch}/photo.png]`);
    expect(asked).toContain(`[attached file: ${forkScratch}/report.txt]`);
    expect(asked).not.toContain(OLD_ROOT);
    // The picture the chat draws from that line opens.
    const drawn = await api.get(`/api/sessions/${fork}/scratchpad/photo.png`);
    expect(drawn.status).toBe(200);
    expect(Buffer.from(await drawn.arrayBuffer())).toEqual(image);
  });

  it("a Session found only by its Trace is indexed in the Workspace the restore put in place", async () => {
    await oldComputerTrace();
    expect(await t.deps.sessionService.adoptUnmanagedTraceSessions()).toBe(1);
    const list = (await (
      await api.get(`/api/projects/${PROJECT}/agents/${AGENT}/sessions`)
    ).json()) as SessionsResponse;
    expect(list.sessions.find((s) => s.sessionId === SID)?.workspace).toBe(workspace);
  });
});
