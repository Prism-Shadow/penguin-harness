/**
 * Paths a Trace recorded before the data root's places were relocated (core's relocation record,
 * `relocations.json`): a Trace is never rewritten, and every place that opens such a path finds it
 * where the record says it is now.
 *
 * - A conversation's history serves the assistant's text with the paths it names moved, so its
 *   file links open; the person's own text and the Trace on disk stay as written.
 * - A conversation forked afterwards attaches its own copies of the pictures and files the person
 *   attached before, and they open.
 * - A Session found only by its Trace is indexed in its Workspace's new place.
 * - A file an organization's message cited under the old data root opens.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  appendRelocation,
  assistantText,
  flavorOf,
  modelVisiblePath,
  requestBegin,
  requestEnd,
  scratchpadDir,
  sessionMeta,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord, SessionMetaPayload } from "@prismshadow/penguin-core";
import { ORG_CONFIG_DEFAULTS } from "@prismshadow/penguin-library-organization/files";
import { OrgStore } from "@prismshadow/penguin-library-organization/store";
import type { MessagesResponse, SessionForkResponse, SessionsResponse } from "../src/api/types.js";
import { apiClient, createTestApp, loginAdmin, writeTraceFile } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT = "default_project";
const AGENT = "default_agent";
const SID = "session-2026-12-01-09-00-00-aabbcc07";
const OLD_ROOT = "/old-computer/alice/.penguin/data";
const OLD_WORKSPACE = "/old-computer/alice/code/site";

describe("paths a Trace recorded before the data root was relocated", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let workspace: string;

  beforeEach(async () => {
    t = await createTestApp();
    api = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    workspace = path.join(t.root, "bob", "code", "site");
    await fs.mkdir(workspace, { recursive: true });
    await appendRelocation(t.root, {
      at: "2026-12-14T09:30:00.000Z",
      from: "posix",
      to: flavorOf(process.platform),
      moves: [
        { from: OLD_ROOT, to: t.root },
        { from: OLD_WORKSPACE, to: workspace },
      ],
    });
  });
  afterEach(async () => {
    await t.cleanup();
  });

  const oldScratchpad = `${OLD_ROOT}/projects/${PROJECT}/agents/${AGENT}/scratchpad/${SID}`;
  const meta: SessionMetaPayload = {
    session_id: SID,
    provider: "custom",
    model_id: "relocated-model",
    model_context_window: 10_000,
    system_prompt: `App Data Dir: ${OLD_ROOT}/projects/${PROJECT}`,
    agent_state: `${OLD_ROOT}/projects/${PROJECT}/agents/${AGENT}/agent_state`,
    workspace: OLD_WORKSPACE,
    source: "user",
  };
  const asked = [
    "look at these",
    `[attached image: ${oldScratchpad}/photo.png]`,
    `[attached file: ${oldScratchpad}/report.txt]`,
  ].join("\n");
  const answered = `Done: [the page](${OLD_WORKSPACE}/index.html), see \`${OLD_WORKSPACE}/style.css\`.`;

  /** The Trace as it was written before: the person attached a picture and a file. */
  async function oldTrace(): Promise<AmspRecord[]> {
    const records = [
      sessionMeta(meta),
      userText(asked),
      requestBegin(),
      assistantText(answered),
      requestEnd("completed"),
    ];
    await writeTraceFile(t.root, PROJECT, AGENT, "2026-12-01", SID, 1, records);
    return records;
  }

  function indexSession(): void {
    t.deps.sessionsRepo.insert({
      sessionId: SID,
      projectId: PROJECT,
      agentId: AGENT,
      provider: "custom",
      modelId: "relocated-model",
      workspace,
      approvalMode: "always-ask",
      title: "The site",
      client: "web",
      hasTrace: true,
      lastActiveAt: "2026-12-01T09:01:00.000Z",
      createdAt: "2026-12-01T09:00:00.000Z",
    });
  }

  const textOf = (m: AmspRecord) => (m.payload as { text?: string }).text;

  it("serves the assistant's text with the paths it names where they are now", async () => {
    await oldTrace();
    indexSession();
    const history = (await (
      await api.get(`/api/sessions/${SID}/messages`)
    ).json()) as MessagesResponse;
    const texts = history.messages.map(textOf);
    expect(texts).toContain(
      `Done: [the page](${path.join(workspace, "index.html")}), see \`${path.join(workspace, "style.css")}\`.`,
    );
    // The person's own text is shown as written.
    expect(texts).toContain(asked);
  });

  it("a fork attaches its own copies of what was attached before, and they open", async () => {
    await oldTrace();
    const scratch = path.join(scratchpadDir(t.root, PROJECT, AGENT), SID);
    await fs.mkdir(scratch, { recursive: true });
    const image = Buffer.from("89504e470d0a1a0a", "hex");
    await fs.writeFile(path.join(scratch, "photo.png"), image);
    await fs.writeFile(path.join(scratch, "report.txt"), "the report");
    indexSession();

    const history = (await (
      await api.get(`/api/sessions/${SID}/messages`)
    ).json()) as MessagesResponse;
    const answer = history.messages.find((m) => textOf(m)?.startsWith("Done:"));
    const res = await api.post(`/api/sessions/${SID}/fork`, { position: answer!.tracePosition });
    expect(res.status).toBe(201);
    const fork = ((await res.json()) as SessionForkResponse).session.sessionId;

    const forked = (await (
      await api.get(`/api/sessions/${fork}/messages`)
    ).json()) as MessagesResponse;
    const question = forked.messages.map(textOf).find((text) => text?.startsWith("look at"))!;
    const forkScratch = modelVisiblePath(path.join(scratchpadDir(t.root, PROJECT, AGENT), fork));
    expect(question).toContain(`[attached image: ${forkScratch}/photo.png]`);
    expect(question).toContain(`[attached file: ${forkScratch}/report.txt]`);
    expect(question).not.toContain(OLD_ROOT);
    // The picture the chat draws from that line opens.
    const drawn = await api.get(`/api/sessions/${fork}/scratchpad/photo.png`);
    expect(drawn.status).toBe(200);
    expect(Buffer.from(await drawn.arrayBuffer())).toEqual(image);
  });

  it("indexes a Session found only by its Trace in its Workspace's new place", async () => {
    await oldTrace();
    expect(await t.deps.sessionService.adoptUnmanagedTraceSessions()).toBe(1);
    const list = (await (
      await api.get(`/api/projects/${PROJECT}/agents/${AGENT}/sessions`)
    ).json()) as SessionsResponse;
    expect(list.sessions.find((s) => s.sessionId === SID)?.workspace).toBe(workspace);
  });

  it("opens a file an organization's message cited under the old data root", async () => {
    t.deps.serverSettingsRepo.setCompanyMode(true);
    const store = new OrgStore(t.deps.config.root);
    const orgDir = store.dir(PROJECT, "acme");
    await store.createLayout(orgDir);
    await store.writeConfig(orgDir, {
      ...ORG_CONFIG_DEFAULTS,
      name: "Acme",
      mission: "Ship the site",
      timezone: "UTC",
      createdBy: "admin",
    });
    await store.writeChart(orgDir, {
      employees: [{ agentId: "acme_ceo", title: "CEO", reportsTo: null, workspace: "ceo" }],
    });
    await fs.mkdir(path.join(orgDir, "handbook"), { recursive: true });
    await fs.writeFile(path.join(orgDir, "handbook", "hiring.md"), "# Hiring");

    const cited = `${OLD_ROOT}/projects/${PROJECT}/organizations/acme/handbook/hiring.md`;
    const res = await api.get(
      `/api/projects/${PROJECT}/organizations/acme/file?path=${encodeURIComponent(cited)}`,
    );
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.text()).toBe("# Hiring");
  });
});
