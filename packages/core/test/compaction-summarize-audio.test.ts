/**
 * What a `compaction.summarize_model` is sent of a user's audio clip (PRFC-0041, PRFC-0046).
 *
 * The Session's model hears the clip, so the context holds it by reference; the summarize model
 * is another entry and may not. The boundary is the real one: the requests an Agent's Session
 * posts to a loopback MMSP endpoint.
 *
 * - Given a summarize model whose entry says `audio_input: false`, when the Session is
 *   compacted, then its request carries the line for a clip that is not sent, and no bytes.
 * - Given one whose entry says nothing, then the host's `supportsChatAudio` answers for it,
 *   exactly as it does for a Session's own model.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AmspRecord } from "@prismshadow/amsp/records";
import {
  addModel,
  createAgent,
  DEFAULT_PROJECT_ID,
  inlineData,
  loadProjectConfig,
  saveProjectConfig,
  userText,
} from "../src/index.js";
import type { AgentAssembly } from "../src/index.js";
import { AUDIO_NOT_SENT_NOTE } from "../src/llm/audio-references.js";
import { startMmspServer, textReply } from "./fixtures/mmsp-server.js";
import type { MmspServer } from "./fixtures/mmsp-server.js";
import { seedProject } from "./seeded-project.js";

/** A 44-byte WAV header with no samples: enough bytes to be a file. */
const WAV = "UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=";
const TALKER = { provider: "custom", model_id: "talker" };
const SUMMARIZER = { provider: "custom", model_id: "summarizer" };

let root: string;
let server: MmspServer;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-summarize-audio-"));
  await seedProject(root);
  server = await startMmspServer(({ model }) =>
    textReply(
      model === SUMMARIZER.model_id ? "[summary]They sent a clip.[/summary]" : "I heard it.",
      null,
    ),
  );
});

afterEach(async () => {
  await server.close();
  await fs.rm(root, { recursive: true, force: true });
});

async function drain(gen: AsyncGenerator<AmspRecord, unknown>): Promise<AmspRecord[]> {
  const all: AmspRecord[] = [];
  for await (const record of gen) all.push(record);
  return all;
}

/** Sends a clip to the Session's model, compacts, and answers what the summarize model was sent. */
async function sentToSummarizer(
  audioInput: { talker?: boolean; summarizer?: boolean },
  assembly?: AgentAssembly,
): Promise<{ type: string; text?: string }[]> {
  for (const ref of [TALKER, SUMMARIZER]) {
    await addModel(root, DEFAULT_PROJECT_ID, {
      ...ref,
      client_type: "mmsp",
      base_url: server.baseUrl,
      api_key: "sk-test",
    });
  }
  const config = await loadProjectConfig(root, DEFAULT_PROJECT_ID);
  for (const entry of config.models) {
    const answer =
      entry.model_id === TALKER.model_id
        ? audioInput.talker
        : entry.model_id === SUMMARIZER.model_id
          ? audioInput.summarizer
          : undefined;
    if (answer !== undefined) entry.audio_input = answer;
  }
  config.compaction = { summarize_model: SUMMARIZER };
  await saveProjectConfig(root, DEFAULT_PROJECT_ID, config);

  const agent = await createAgent({ root, ...(assembly !== undefined ? { assembly } : {}) });
  const workspaceDir = path.join(root, "ws");
  await fs.mkdir(workspaceDir);
  const session = await agent.createSession({
    workspaceDir,
    provider: TALKER.provider,
    modelId: TALKER.model_id,
  });
  try {
    await drain(session.run([userText("What is said?"), inlineData("user", WAV, "audio/wav")]));
    const compaction = await drain(session.compact());
    const end = compaction.find(
      (record) => (record.payload as { type?: string }).type === "compaction_end",
    );
    expect((end?.payload as { status?: string } | undefined)?.status).toBe("completed");
  } finally {
    session.dispose();
  }
  const itemsFor = (model: string) =>
    server.requests
      .filter((request) => request.model === model)
      .flatMap((request) => request.messages.flatMap((message) => message.content_items));
  // The context really holds the clip: the Session's own model was sent its bytes.
  expect(itemsFor(TALKER.model_id).map((item) => item.type)).toContain("inline_data.done");
  const items = itemsFor(SUMMARIZER.model_id);
  expect(items).not.toEqual([]);
  return items;
}

describe("a clip in the context a summarize model reads", () => {
  it("is one line, not its bytes, when the entry says audio_input: false", async () => {
    const items = await sentToSummarizer({ talker: true, summarizer: false });
    expect(items.map((item) => item.type)).not.toContain("inline_data.done");
    expect(items.map((item) => item.text)).toContain(AUDIO_NOT_SENT_NOTE);
  });

  it("follows the host's answer when the entry says nothing", async () => {
    const items = await sentToSummarizer(
      {},
      { supportsChatAudio: (modelId) => modelId === TALKER.model_id },
    );
    expect(items.map((item) => item.type)).not.toContain("inline_data.done");
    expect(items.map((item) => item.text)).toContain(AUDIO_NOT_SENT_NOTE);
  });

  it("is sent to one that hears audio", async () => {
    const items = await sentToSummarizer({ talker: true, summarizer: true });
    expect(items.map((item) => item.type)).toContain("inline_data.done");
  });
});
