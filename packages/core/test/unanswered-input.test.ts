/**
 * What the user sent and nobody answered yet, across a stop or a failed request, a compaction and
 * a restart: the next request carries it once, attachments included, and no note quotes it too.
 * Read off the wire of a loopback server.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { imageUrlMessage, inlineData, userText } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { addModel, createAgent, loadProjectConfig, saveProjectConfig } from "../src/index.js";
import type { MmspReply } from "./fixtures/mmsp-server.js";
import { startMmspServer, textReply } from "./fixtures/mmsp-server.js";
import { seedProject } from "./seeded-project.js";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const usage = { cached_tokens: 0, prompt_tokens: 3000, thoughts_tokens: 0, response_tokens: 10 };
const options = { approve: async () => "allow" as const };
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const refused = (status: number, type: string, message: string): MmspReply =>
  ({ events: [], error: { type, message, status, status_code: status } }) as never;
const noKey = refused(401, "authentication_error", "bad key");

async function drain(stream: AsyncGenerator<AmspRecord, unknown>): Promise<AmspRecord[]> {
  const records: AmspRecord[] = [];
  for await (const record of stream) records.push(record);
  return records;
}

/** A Session on a loopback model whose reply is chosen per request by `state.reply`. */
async function start(compaction: Record<string, unknown> = {}) {
  const state: { reply: () => MmspReply } = { reply: () => textReply("fine", usage) };
  const server = await startMmspServer(() => state.reply());
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-unanswered-"));
  cleanups.push(
    () => fs.rm(root, { recursive: true, force: true }),
    () => server.close(),
  );
  await seedProject(root);
  await addModel(root, "default_project", {
    provider: "custom",
    model_id: "m",
    client_type: "mmsp",
    base_url: server.baseUrl,
    api_key: "sk-test",
    context_window: 200_000,
  });
  const config = await loadProjectConfig(root, "default_project");
  await saveProjectConfig(root, "default_project", { ...config, compaction });
  const workspaceDir = path.join(root, "ws");
  await fs.mkdir(workspaceDir);
  const agent = await createAgent({ root });
  let session = await agent.createSession({ workspaceDir, provider: "custom", modelId: "m" });
  cleanups.push(async () => session.dispose());
  return {
    state,
    get session() {
      return session;
    },
    async restart(vision = true) {
      const config = await loadProjectConfig(root, "default_project");
      const models = config.models.map((model) => ({ ...model, vision }));
      await saveProjectConfig(root, "default_project", { ...config, models });
      const { sessionId } = session;
      session.dispose();
      session = await (await createAgent({ root })).resumeSession({ sessionId });
    },
    /** The last request: its messages as text, and how many items of a kind it holds. */
    last() {
      const { messages } = server.requests.at(-1)! as unknown as {
        messages: { content_items: { type: string }[] }[];
      };
      const items = messages.flatMap((message) => message.content_items);
      return {
        text: JSON.stringify(messages),
        count: (kind: string) => items.filter((item) => item.type.startsWith(kind)).length,
      };
    },
  };
}

const times = (text: string, words: string): number => text.split(words).length - 1;

describe("unanswered input", () => {
  const ways = ["stopped before the request", "refused with a 401"] as const;
  const between = ["nothing", "a compaction without a summary", "a discard"] as const;
  const cases = ways.flatMap((way) =>
    between.flatMap((what) => [false, true].map((restart) => ({ way, what, restart }))),
  );

  it.each(cases)(
    "is sent once with its image: $way, then $what, restart $restart",
    async ({ way, what, restart }) => {
      const run = await start(what === "a discard" ? { mode: "discard" } : {});
      await drain(run.session.run([userText("QUESTION_ONE")], options));

      const stop = new AbortController();
      if (way === "stopped before the request") stop.abort();
      else run.state.reply = () => noKey;
      await drain(
        run.session.run([userText("LOOK_AT_THIS"), imageUrlMessage(PNG)], {
          ...options,
          signal: stop.signal,
        }),
      );
      run.state.reply = () => noKey;
      if (what !== "nothing") await drain(run.session.compact(options));
      run.state.reply = () => textReply("fine", usage);
      if (restart) await run.restart();
      await drain(run.session.run([userText("NEXT")], options));

      const request = run.last();
      expect(times(request.text, "LOOK_AT_THIS")).toBe(1);
      expect(request.count("image_url")).toBe(1);
      expect(request.text).not.toContain("carried across context compaction");

      // It was answered with that request: neither a later one nor a restart brings it again.
      await run.restart();
      await drain(run.session.run([userText("AFTER")], options));
      expect(run.last().count("image_url")).toBe(1);
      expect(times(run.last().text, "LOOK_AT_THIS")).toBe(1);
    },
  );

  it("keeps an image and a file through two failed requests", async () => {
    const run = await start();
    run.state.reply = () => noKey;
    const file = inlineData("user", Buffer.from("RIFF").toString("base64"), "application/pdf");
    await drain(run.session.run([userText("LOOK_AT_THIS"), imageUrlMessage(PNG), file], options));
    await drain(run.session.run([userText("AGAIN")], options));
    run.state.reply = () => textReply("fine", usage);
    await drain(run.session.run([userText("NEXT")], options));
    expect(run.last().count("image_url")).toBe(1);
    expect(run.last().count("inline_data")).toBe(1);
    expect(times(run.last().text, "LOOK_AT_THIS")).toBe(1);
  });

  it.each([false, true])(
    "says so instead of sending a refused file for ever, restart %s",
    async (restart) => {
      const run = await start();
      const file = inlineData("user", Buffer.from("RIFF").toString("base64"), "application/pdf");
      run.state.reply = () => refused(400, "invalid_request_error", "unreadable file");
      await drain(run.session.run([userText("LOOK_AT_THIS"), file], options));
      run.state.reply = () => textReply("fine", usage);
      if (restart) await run.restart();
      await drain(run.session.run([userText("NEXT")], options));
      expect(run.last().count("inline_data")).toBe(0);
      expect(times(run.last().text, "LOOK_AT_THIS")).toBe(1);
      expect(times(run.last().text, "[attachment not sent again:")).toBe(1);
    },
  );

  it("says so where the model takes no images by then", async () => {
    const run = await start();
    run.state.reply = () => noKey;
    await drain(run.session.run([userText("LOOK_AT_THIS"), imageUrlMessage(PNG)], options));
    run.state.reply = () => textReply("fine", usage);
    await run.restart(false);
    await drain(run.session.run([userText("NEXT")], options));
    expect(run.last().count("image_url")).toBe(0);
    expect(times(run.last().text, "[image omitted: target model does not accept images]")).toBe(1);
  });

  it("goes once behind the note of a refused request, which leaves it out of its quotes", async () => {
    const run = await start();
    await drain(run.session.run([userText("QUESTION_ONE")], options));
    let requests = 0;
    run.state.reply = () =>
      ++requests <= 1
        ? refused(400, "invalid_request_error", "prompt is too long: maximum context length")
        : textReply("fine", usage);
    await drain(run.session.run([userText("LOOK_AT_THIS")], options));
    expect(requests).toBe(2);
    expect(run.last().text).toContain("QUESTION_ONE");
    expect(times(run.last().text, "LOOK_AT_THIS")).toBe(1);
  });
});
