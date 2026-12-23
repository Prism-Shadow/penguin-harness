/**
 * Manual audio detection on a draft model.
 *
 * - A member, invalid draft or cleared credential cannot spend the Project's key.
 * - The owner sends one small, playable WAV on the draft connection without saving the model.
 * - A text-only reply reporting missing audio leaves the capability undecided.
 * - Only explicit input refusals rule out audio. Auth, transport and empty replies do not.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { classifyAudioProbe } from "../src/audio-detect.js";
import { startMmspServer, textReply, type MmspServer } from "./fixtures/mmsp-server.js";
import { makeProjectHarness, type ApiClient, type ProjectHarness } from "./standalone-app.js";

const project = "/api/projects/default_project";
const url = `${project}/models/detect-audio`;

describe("manual audio detection", () => {
  let t: ProjectHarness;
  let owner: ApiClient;
  let mmsp: MmspServer;
  const draft = () => ({
    provider: "custom",
    modelId: "draft-model",
    apiKey: "sk-draft",
    baseUrl: mmsp.baseUrl,
    clientType: "mmsp",
  });

  beforeAll(async () => {
    t = await makeProjectHarness();
    owner = t.client(await t.user("admin", { isAdmin: true }));
    mmsp = await startMmspServer(({ model }) =>
      textReply(model === "text-only" ? "missing" : "Beep.", null),
    );
  });

  afterAll(async () => {
    await mmsp?.close();
    await t?.cleanup();
  });

  it("blocks members and invalid drafts before sending a request", async () => {
    const member = t.client(await t.user("member"));
    await owner.post(`${project}/members`, { userId: "member" });
    const before = mmsp.requests.length;
    expect((await member.post(url, draft())).status).toBe(403);
    expect((await owner.post(url, { ...draft(), modelId: "" })).status).toBe(400);
    expect(mmsp.requests).toHaveLength(before);
  });

  it("sends one bounded WAV probe without saving the draft", async () => {
    const before = mmsp.requests.length;
    const response = await owner.post(url, draft());
    expect(await response.json()).toEqual({ outcome: "supported" });
    expect(mmsp.requests).toHaveLength(before + 1);
    const sent = mmsp.requests.at(-1)!;
    expect(sent.headers.authorization).toBe("Bearer sk-draft");
    expect(sent.config.max_tokens).toBeLessThanOrEqual(16);
    expect(sent.config.tools ?? []).toEqual([]);
    expect(sent.messages).toHaveLength(1);
    expect(sent.messages[0]!.role).toBe("user");
    const items = sent.messages[0]!.content_items;
    const clip = items.find((item) => item.type === "inline_data.done");
    expect(clip?.mime_type).toBe("audio/wav");
    const wav = Buffer.from(clip!.data!, "base64");
    expect(wav.length).toBeLessThan(8192);
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.readUInt32LE(4)).toBe(wav.length - 8);
    expect(wav.toString("ascii", 8, 16)).toBe("WAVEfmt ");
    expect(wav.readUInt16LE(20)).toBe(1);
    expect(wav.readUInt32LE(28)).toBe(wav.readUInt32LE(24) * wav.readUInt16LE(32));
    expect(wav.toString("ascii", 36, 40)).toBe("data");
    expect(wav.readUInt32LE(40)).toBe(wav.length - 44);
    expect(wav.subarray(44).some((byte) => byte !== 0)).toBe(true);
    expect(await (await owner.get(`${project}/models`)).text()).not.toContain("draft-model");
  });

  it("fails before sending a draft that clears its only credential", async () => {
    const before = mmsp.requests.length;
    const response = await owner.post(url, {
      ...draft(),
      clientType: "openai-chat",
      clearApiKey: true,
    });
    expect(await response.json()).toMatchObject({ outcome: "failed" });
    expect(mmsp.requests).toHaveLength(before);
  });

  it("recognizes a transport that rejects inline audio before it sends a request", async () => {
    const before = mmsp.requests.length;
    const response = await owner.post(url, { ...draft(), clientType: "openai-chat" });
    expect(await response.json()).toMatchObject({ outcome: "unsupported" });
    expect(mmsp.requests).toHaveLength(before);
  });

  it("does not accept a completed reply reporting missing audio", async () => {
    const response = await owner.post(url, { ...draft(), modelId: "text-only" });
    expect(await response.json()).toMatchObject({ outcome: "failed" });
  });

  it.each([
    "This model does not support audio input",
    "Invalid content type 'input_audio' for this model",
    "Audio input is not supported",
    "Unsupported modality: audio",
  ])("recognizes an explicit refusal: %s", (errorMessage) => {
    expect(classifyAudioProbe({ status: "fatal", errorMessage }, "")).toBe("unsupported");
  });

  it("leaves auth, transport, unrelated errors and empty replies undecided", () => {
    expect(classifyAudioProbe({ status: "fatal", errorCode: "auth" }, "")).toBe("failed");
    const network = { status: "retryable", errorCode: "network" } as const;
    expect(classifyAudioProbe(network, "tone")).toBe("failed");
    const errorMessage = "401 Unauthorized: invalid API key for audio-model";
    expect(classifyAudioProbe({ status: "fatal", errorMessage }, "")).toBe("failed");
    expect(classifyAudioProbe({ status: "completed" }, "")).toBe("failed");
    expect(classifyAudioProbe({ status: "completed" }, "ok")).toBe("failed");
  });
});
