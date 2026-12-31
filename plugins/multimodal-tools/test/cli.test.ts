/**
 * `penguin tools …` as an Agent runs it, against a scripted model and a data root on disk.
 *
 * - In either language, video help points to the bound model's options and keeps the image
 *   aspect ratios in image help.
 * - Before a video is generated, `list` shows the bound model's flags and supported values,
 *   omitting the duration range when unknown. Neither help nor listing sends a request.
 * - Given a bound image model, an Agent's `t2i` inside its Session hands the image back to the
 *   terminal, keeps it in the Session's folder, and the request is marked as this plugin's `t2i`.
 * - An image request can keep 3:4 when the video model does not accept it.
 * - Raw PCM speech comes back as a WAV file a player opens.
 * - A recording reaches the model only as the bytes the terminal sent; on DeepSeek's recognizer a
 *   container it refuses is turned away before anything is sent.
 * - Image understanding runs on the Project's vision model, with the question asked.
 * - Given reference images, image generation sends each after the prompt, files first and typed
 *   by their bytes, then addresses as they are; a model whose row is marked without image input
 *   refuses them, and so does a file that is not a PNG, JPEG, GIF or WebP, a ninth image or an
 *   address that is not http(s), each before anything is sent.
 * - Video generation takes reference images the same way, and a video model marked without image
 *   input refuses them, naming itself as a video model.
 * - A tool with no model, a bad option, or `--detach` outside a Session is refused, and nothing
 *   reaches the model.
 * - A run with no Session stores nothing.
 * - A detached run is found by `status` once it is done, which saves its files on request; a run
 *   in flight is stopped by `cancel`, and `status` then says it was cancelled.
 * - A run the model fails is reported with its reason and exit code 1, its files not kept.
 * - `list` shows every tool with the model it runs on, the vision model for image understanding.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EmptyResponseError, UpstreamError } from "@prismshadow/mmsp";
import { Tools } from "../src/tools.js";
import {
  answer,
  bindings,
  JPEG,
  modelTable,
  PNG,
  runCli,
  scriptedModel,
  tempRoot,
  WAV,
  type Reply,
} from "./helpers.js";

const PROJECT = "research";
const SESSION = "s-0001";
const IMAGE = { provider: "openai", modelId: "gpt-image-2.5-flare" };
const SPEECH = { provider: "google", modelId: "gemini-3.8-flash-tts" };
const ASR = { provider: "deepseek", modelId: "deepseek-asr" };
const VISION = { provider: "google", modelId: "gemini-4-argon" };
const VIDEO = { provider: "google", modelId: "gemini-omni-1.2-flash" };
const DASH_VIDEO = { provider: "dashscope", modelId: "wan3.0-video" };
const agent = {
  userId: "u1",
  isAdmin: false,
  projectId: PROJECT,
  sessionId: SESSION,
  agentId: "a1",
};
const terminal = { userId: "u1", isAdmin: false, projectId: PROJECT };

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((r) => fs.rm(r, { recursive: true, force: true })));
});

async function setup(
  reply: Parameters<typeof scriptedModel>[0],
  bound: Record<string, typeof IMAGE> = {},
  imageVision?: boolean,
  videoVision?: boolean,
) {
  const root = await tempRoot();
  roots.push(root);
  const model = scriptedModel(reply);
  const tools = new Tools({
    requests: model,
    bindings: bindings(bound),
    models: modelTable(
      [
        { ...IMAGE, ...(imageVision !== undefined ? { vision: imageVision } : {}) },
        { ...SPEECH },
        { ...ASR },
        { ...VISION },
        { ...VIDEO, ...(videoVision !== undefined ? { vision: videoVision } : {}) },
        { ...DASH_VIDEO, clientType: "dashscope-video" },
      ],
      VISION,
    ),
    root,
  });
  const sessionDir = path.join(root, PROJECT, ".multimodal-tools", "sessions", SESSION);
  return { root, model, tools, sessionDir };
}

/** One MMSP usage bucket (MMSP 0.6.0 splits every bucket by modality). */
const bucket = (over: { text?: number; image?: number; audio?: number }) => ({
  text: 0,
  image: 0,
  video: 0,
  audio: 0,
  tool: 0,
  ...over,
});

const image: Reply = answer([{ type: "inline_data.done", mime_type: "image/png", data: PNG }], {
  cached_tokens: bucket({}),
  prompt_tokens: bucket({ text: 12 }),
  thoughts_tokens: null,
  response_tokens: bucket({ image: 4096 }),
});

describe("penguin tools", () => {
  it.each(["en", "zh"])(
    "shows video examples and where to check model limits in %s help, keeping 3:4 in image help",
    async (language) => {
      const { model, tools } = await setup(() => image);
      const video = await runCli(tools, ["tools", "t2v", "--help"], agent, {}, language);
      expect(video.exitCode, video.stderr).toBe(0);
      expect(video.stdout).toContain("9:16");
      expect(video.stdout).toContain("16:9");
      expect(video.stdout).not.toContain("3:4");
      expect(video.stdout).toContain("penguin tools list --json");
      const still = await runCli(tools, ["tools", "t2i", "--help"], agent, {}, language);
      expect(still.exitCode, still.stderr).toBe(0);
      expect(still.stdout).toContain("3:4");
      expect(model.received).toEqual([]);
    },
  );

  it("lists the bound video model's known options without making a test video", async () => {
    const omni = await setup(() => image, { t2v: VIDEO });
    const google = await runCli(omni.tools, ["tools", "list"], agent);
    expect(google.exitCode, google.stderr).toBe(0);
    expect(google.stdout).toMatch(/--aspect-ratio\s+.*9:16/);
    expect(google.stdout).not.toContain("3:4");
    expect(google.stdout).toMatch(/--resolution\s+.*720p/);
    expect(google.stdout).toMatch(/--duration\s+3–15 s/);
    expect(omni.model.received).toEqual([]);

    const wan = await setup(() => image, { t2v: DASH_VIDEO });
    const dash = await runCli(wan.tools, ["tools", "list"], agent);
    expect(dash.exitCode, dash.stderr).toBe(0);
    expect(dash.stdout).toMatch(/--aspect-ratio\s+.*3:4/);
    expect(dash.stdout).not.toContain("4K");
    expect(dash.stdout).not.toContain("--duration");
    expect(wan.model.received).toEqual([]);
  });

  it("hands a generated image back, keeps it in the Session, and marks the request as this plugin's t2i", async () => {
    const { model, tools, sessionDir } = await setup(() => image, { t2i: IMAGE });
    const run = await runCli(
      tools,
      ["tools", "t2i", "a", "penguin", "reading", "--aspect-ratio", "1:1", "--json"],
      agent,
    );
    expect(run.exitCode, run.stderr).toBe(0);
    expect(run.files).toHaveLength(1);
    expect(run.files[0]).toMatchObject({ mimeType: "image/png" });
    expect(Buffer.from(run.files[0]!.data)).toEqual(PNG);
    const record = JSON.parse(run.stdout) as {
      status: string;
      files: { name: string; url: string }[];
      usage: unknown;
    };
    expect(record.status).toBe("completed");
    expect(record.usage).toMatchObject({
      prompt_tokens: { text: 12 },
      response_tokens: { image: 4096 },
    });
    expect(record.files[0]!.url).toContain(`/sessions/${SESSION}/files/${run.files[0]!.name}`);
    expect(await fs.readFile(path.join(sessionDir, run.files[0]!.name))).toEqual(PNG);
    expect(model.received).toHaveLength(1);
    expect(model.received[0]!.scope).toEqual({
      projectId: PROJECT,
      sessionId: SESSION,
      purpose: "@penguinharness/multimodal-tools:t2i",
    });
    expect(model.received[0]!.model).toEqual(IMAGE);
    expect(model.received[0]!.request.config).toEqual({ image_config: { aspect_ratio: "1:1" } });
    expect(model.received[0]!.request.messages[0]!.content_items).toEqual([
      { type: "text.done", text: "a penguin reading" },
    ]);
  });

  it("returns raw PCM speech as a WAV file", async () => {
    const pcm = Buffer.from([0, 0, 1, 0, 255, 255, 0, 0]);
    const { tools } = await setup(
      () =>
        answer([
          { type: "inline_data.done", mime_type: "audio/L16; rate=16000; channels=1", data: pcm },
        ]),
      { t2s: SPEECH },
    );
    const run = await runCli(tools, ["tools", "t2s", "Welcome.", "--voice", "Kore"], agent);
    expect(run.exitCode, run.stderr).toBe(0);
    const wav = Buffer.from(run.files[0]!.data);
    expect(run.files[0]!.mimeType).toBe("audio/wav");
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.readUInt32LE(24)).toBe(16000);
    expect(wav.subarray(44)).toEqual(pcm);
    expect(run.files[0]!.name.endsWith(".wav")).toBe(true);
  });

  it("sends the original recording with a transcription instruction on a Google content route", async () => {
    const question = "When does the next train leave?";
    const { model, tools } = await setup(() => answer([{ type: "text.done", text: question }]), {
      s2t: VISION,
    });
    const result = await (
      await tools.start(PROJECT, SESSION, "s2t", {
        audio: { mimeType: "audio/x-wav", data: WAV },
      })
    ).done;
    expect(result.record.text).toBe(question);
    expect(model.received).toHaveLength(1);
    expect(model.received[0]!.request.messages[0]!.content_items).toEqual([
      { type: "inline_data.done", mime_type: "audio/wav", data: WAV },
      { type: "text.done", text: expect.stringContaining("or answer questions") },
    ]);
  });

  it.each(["", "  \n "])(
    "completes speech recognition when the provider heard no words",
    async (transcript) => {
      const { tools } = await setup(() => answer([{ type: "text.done", text: transcript }]), {
        s2t: ASR,
      });
      const result = await runCli(
        tools,
        ["tools", "s2t", "--audio", "quiet.wav", "--json"],
        agent,
        {
          "quiet.wav": { name: "quiet.wav", data: WAV },
        },
      );
      expect(result.exitCode, result.stderr).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({ operation: "s2t", status: "completed" });
    },
  );

  it("accepts a completed empty ASR response locally or through an MMSP server", async () => {
    const usage = {
      cached_tokens: null,
      prompt_tokens: bucket({ audio: 1 }),
      thoughts_tokens: null,
      response_tokens: bucket({}),
    };
    const client = "OpenaiTranscriptionClient";
    const wire = {
      type: "EmptyResponseError",
      client,
      finish_reason: "stop",
      usage_metadata: usage,
    };
    const empty = (client: string, finishReason: string) =>
      new EmptyResponseError({ client, finishReason, usageMetadata: usage });
    const gateway = (status: number | null) =>
      new UpstreamError({
        client: "MmspClient",
        status,
        errorType: wire.type,
        message: "No transcript",
        error: wire,
      });
    for (const [error, completed] of [
      [empty(client, "stop"), true],
      [gateway(null), true],
      [empty(client, "length"), false],
      [empty("GoogleOfficialClient", "stop"), false],
      [gateway(503), false],
    ] as const) {
      const { tools } = await setup(
        () => {
          throw error;
        },
        { s2t: ASR },
      );
      const run = await runCli(tools, ["tools", "s2t", "--audio", "quiet.wav", "--json"], agent, {
        "quiet.wav": { name: "quiet.wav", data: WAV },
      });
      expect(run.exitCode).toBe(completed ? 0 : 1);
      if (completed) expect(JSON.parse(run.stdout)).toMatchObject({ status: "completed", usage });
    }
  });

  it("transcribes the recording the terminal sent, and turns away a container DeepSeek refuses before sending", async () => {
    const { model, tools } = await setup(
      () => answer([{ type: "text.done", text: "Recorded words" }]),
      { s2t: ASR },
    );
    const ok = await runCli(tools, ["tools", "s2t", "--audio", "talk.wav"], agent, {
      "talk.wav": { name: "talk.wav", data: WAV },
    });
    expect(ok.exitCode, ok.stderr).toBe(0);
    expect(ok.stdout).toBe("Recorded words\n");
    expect(model.received[0]!.request.messages[0]!.content_items).toEqual([
      { type: "inline_data.done", mime_type: "audio/wav", data: WAV },
    ]);
    const webm = await runCli(tools, ["tools", "s2t", "--audio", "talk.webm"], agent, {
      "talk.webm": { name: "talk.webm", data: Buffer.from("1a45dfa3", "hex") },
    });
    expect(webm.exitCode).toBe(1);
    expect(webm.stderr).toContain("DeepSeek ASR accepts 16-bit PCM WAV or Ogg Opus");
    expect(model.received).toHaveLength(1);
  });

  it("reads an image with the Project's vision model and the question asked", async () => {
    const { model, tools } = await setup(() =>
      answer([{ type: "text.done", text: "A bar chart." }]),
    );
    const run = await runCli(
      tools,
      ["tools", "i2t", "--image", "chart.png", "--prompt", "What is it?"],
      agent,
      {
        "chart.png": { name: "chart.png", data: PNG },
      },
    );
    expect(run.exitCode, run.stderr).toBe(0);
    expect(run.stdout).toBe("A bar chart.\n");
    expect(model.received[0]!.model).toEqual(VISION);
    expect(model.received[0]!.scope.purpose).toBe("@penguinharness/multimodal-tools:i2t");
    expect(model.received[0]!.request.messages[0]!.content_items).toEqual([
      { type: "text.done", text: "What is it?" },
      { type: "inline_data.done", mime_type: "image/png", data: PNG },
    ]);
  });

  it("bases an image on reference images: files after the prompt, typed by their bytes, then addresses", async () => {
    const { model, tools } = await setup(() => image, { t2i: IMAGE });
    const run = await runCli(
      tools,
      [
        "tools",
        "t2i",
        "the same penguin, now on skis",
        "--ref-url",
        "https://example.org/slope.webp",
        "--ref",
        "penguin.png",
        "--ref",
        "photo.png",
      ],
      agent,
      {
        "penguin.png": { name: "penguin.png", data: PNG },
        // Named .png, but a JPEG by its bytes: it is sent as what it is.
        "photo.png": { name: "photo.png", data: JPEG },
      },
    );
    expect(run.exitCode, run.stderr).toBe(0);
    expect(model.received[0]!.request.messages[0]!.content_items).toEqual([
      { type: "text.done", text: "the same penguin, now on skis" },
      { type: "inline_data.done", mime_type: "image/png", data: PNG },
      { type: "inline_data.done", mime_type: "image/jpeg", data: JPEG },
      { type: "image_url.done", image_url: "https://example.org/slope.webp" },
    ]);
  });

  it("refuses reference images on a model marked without image input, saying what to do, sending nothing", async () => {
    const { model, tools } = await setup(() => image, { t2i: IMAGE }, false);
    const run = await runCli(
      tools,
      ["tools", "t2i", "the same penguin", "--ref", "penguin.png"],
      agent,
      { "penguin.png": { name: "penguin.png", data: PNG } },
    );
    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain(
      "The image model openai / gpt-image-2.5-flare does not take reference images",
    );
    expect(run.stderr).toContain("Generate without reference images");
    // The same model still generates from a prompt alone.
    const plain = await runCli(tools, ["tools", "t2i", "a penguin"], agent);
    expect(plain.exitCode, plain.stderr).toBe(0);
    expect(model.received).toHaveLength(1);
  });

  it("refuses a reference that is not an image, a ninth one and a non-http address, sending nothing", async () => {
    const { model, tools } = await setup(() => image, { t2i: IMAGE });
    const notImage = await runCli(
      tools,
      ["tools", "t2i", "a penguin", "--ref", "a.png", "--ref", "notes.png"],
      agent,
      {
        "a.png": { name: "a.png", data: PNG },
        "notes.png": { name: "notes.png", data: Buffer.from("just some text") },
      },
    );
    expect(notImage.exitCode).toBe(2);
    expect(notImage.stderr).toContain("Reference image 2 is not a PNG, JPEG, GIF or WebP image.");
    const nine = Array.from({ length: 9 }, (_, i) => `https://example.org/${i}.png`);
    const tooMany = await runCli(
      tools,
      ["tools", "t2i", "a penguin", ...nine.flatMap((url) => ["--ref-url", url])],
      agent,
    );
    expect(tooMany.exitCode).toBe(2);
    expect(tooMany.stderr).toContain("Send at most 8 reference images; 9 were given.");
    const local = await runCli(
      tools,
      ["tools", "t2i", "a penguin", "--ref-url", "file:///etc/hosts"],
      agent,
    );
    expect(local.exitCode).toBe(2);
    expect(local.stderr).toContain("must be an http:// or https:// address without credentials");
    expect(model.received).toEqual([]);
  });

  it("bases a video on reference images, and a video model marked without image input refuses them", async () => {
    const video: Reply = answer(
      [{ type: "inline_data.done", mime_type: "video/mp4", data: Buffer.from("mp4") }],
      {
        cached_tokens: bucket({}),
        prompt_tokens: bucket({ text: 6, image: 1000 }),
        thoughts_tokens: null,
        response_tokens: bucket({}),
      },
    );
    const { model, tools } = await setup(() => video, { t2v: VIDEO });
    const run = await runCli(
      tools,
      [
        "tools",
        "t2v",
        "this penguin waddling",
        "--duration",
        "4",
        "--ref",
        "penguin.png",
        "--ref-url",
        "https://example.org/beach.jpg",
      ],
      agent,
      { "penguin.png": { name: "penguin.png", data: PNG } },
    );
    expect(run.exitCode, run.stderr).toBe(0);
    expect(model.received[0]!.request.config).toEqual({ video_config: { duration: 4 } });
    expect(model.received[0]!.request.messages[0]!.content_items).toEqual([
      { type: "text.done", text: "this penguin waddling" },
      { type: "inline_data.done", mime_type: "image/png", data: PNG },
      { type: "image_url.done", image_url: "https://example.org/beach.jpg" },
    ]);

    const blind = await setup(() => video, { t2v: VIDEO }, undefined, false);
    const refused = await runCli(
      blind.tools,
      ["tools", "t2v", "this penguin waddling", "--ref", "penguin.png"],
      agent,
      { "penguin.png": { name: "penguin.png", data: PNG } },
    );
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain(
      "The video model google / gemini-omni-1.2-flash does not take reference images",
    );
    expect(refused.stderr).toContain("bind a video model that does");
    expect(blind.model.received).toEqual([]);
  });

  it("keeps 3:4 available for images when the video model rejects it", async () => {
    const { model, tools } = await setup(() => image, { t2i: IMAGE, t2v: VIDEO });
    const run = await runCli(tools, ["tools", "t2i", "a bird", "--aspect-ratio", "3:4"], agent);
    expect(run.exitCode, run.stderr).toBe(0);
    expect(model.received[0]!.request.config).toEqual({ image_config: { aspect_ratio: "3:4" } });
  });

  it("refuses a tool with no model, a bad option and --detach outside a Session, sending nothing", async () => {
    const { model, tools } = await setup(() => image, { t2i: IMAGE });
    const unbound = await runCli(tools, ["tools", "t2v", "a kite"], agent);
    expect(unbound.exitCode).toBe(1);
    expect(unbound.stderr).toContain("No model is bound to t2v title");
    const badRatio = await runCli(
      tools,
      ["tools", "t2i", "a kite", "--aspect-ratio", "5:4"],
      agent,
    );
    expect(badRatio.exitCode).toBe(2);
    expect(badRatio.stderr).toContain("Unsupported aspect ratio '5:4'");
    const detached = await runCli(tools, ["tools", "t2i", "a kite", "--detach"], terminal);
    expect(detached.exitCode).toBe(2);
    expect(detached.stderr).toContain("--detach keeps the run in its Session");
    expect(model.received).toEqual([]);
  });

  it("stores nothing for a run with no Session, and still hands its file back", async () => {
    const { root, tools } = await setup(() => image, { t2i: IMAGE });
    const run = await runCli(tools, ["tools", "t2i", "a kite"], terminal);
    expect(run.exitCode, run.stderr).toBe(0);
    expect(run.files).toHaveLength(1);
    expect(run.stdout.trim()).toBe(run.files[0]!.name);
    await expect(fs.stat(path.join(root, PROJECT, ".multimodal-tools"))).rejects.toThrow();
  });

  it("finds a detached run with status once done, saving its files on request", async () => {
    const { tools } = await setup(() => image, { t2i: IMAGE });
    const started = await runCli(tools, ["tools", "t2i", "a kite", "--detach", "--json"], agent);
    expect(started.exitCode, started.stderr).toBe(0);
    expect(started.files).toEqual([]);
    const { id, status } = JSON.parse(started.stdout) as { id: string; status: string };
    expect(status).toBe("running");
    await tools.runs.waitFor(PROJECT, id);
    const peek = await runCli(tools, ["tools", "status", id, "--json"], agent);
    expect(JSON.parse(peek.stdout)).toMatchObject({ id, status: "completed" });
    expect(peek.files).toEqual([]);
    const saved = await runCli(tools, ["tools", "status", id, "--out", "./images"], agent);
    expect(saved.exitCode, saved.stderr).toBe(0);
    expect(Buffer.from(saved.files[0]!.data)).toEqual(PNG);
  });

  it("stops a run in flight with cancel, and status then says it was cancelled", async () => {
    const { tools, sessionDir } = await setup(() => ({ hang: true }), { t2i: IMAGE });
    const started = await runCli(tools, ["tools", "t2i", "a kite", "--detach"], agent);
    const id = started.stdout.trim();
    const running = await runCli(tools, ["tools", "status", id, "--json"], agent);
    expect(JSON.parse(running.stdout)).toMatchObject({ status: "running" });
    const cancelled = await runCli(tools, ["tools", "cancel", id, "--json"], agent);
    expect(cancelled.exitCode, cancelled.stderr).toBe(0);
    expect(JSON.parse(cancelled.stdout)).toMatchObject({ id, status: "cancelled" });
    const after = await runCli(tools, ["tools", "status", id], agent);
    expect(after.exitCode).toBe(1);
    expect(after.stderr).toContain("cancelled");
    expect((await fs.readdir(sessionDir)).filter((f) => !f.endsWith(".json"))).toEqual([]);
  });

  it("reports a failed run with its reason and keeps none of its files", async () => {
    const { tools, sessionDir } = await setup(
      () => answer([{ type: "text.done", text: "I cannot draw that." }]),
      {
        t2i: IMAGE,
      },
    );
    const run = await runCli(tools, ["tools", "t2i", "a kite"], agent);
    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("The model returned no image file.");
    expect(run.files).toEqual([]);
    expect((await fs.readdir(sessionDir)).filter((f) => !f.endsWith(".json"))).toEqual([]);
  });

  it("lists every tool with the model it runs on, the vision model reading images", async () => {
    const { tools } = await setup(() => image, { t2i: IMAGE });
    const run = await runCli(tools, ["tools", "list", "--json"], agent);
    const ops = JSON.parse(run.stdout) as { operation: string; via: string; model?: unknown }[];
    expect(ops.map((o) => o.operation)).toEqual([
      "t2t",
      "i2t",
      "search",
      "fetch",
      "t2i",
      "t2v",
      "t2s",
      "s2t",
    ]);
    expect(ops.find((o) => o.operation === "t2i")).toMatchObject({ via: "binding", model: IMAGE });
    expect(ops.find((o) => o.operation === "i2t")).toMatchObject({ via: "vision", model: VISION });
    expect(ops.find((o) => o.operation === "t2v")?.model).toBeUndefined();
  });
});
