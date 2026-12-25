/**
 * Composer audio clips (PRFC-0041): POST /api/sessions/:id/tasks with `{type:"audio"}` parts.
 *
 * - A WAV or MP3 data URL reaches the Session as one user `inline_data` record, after the text and
 *   the images, its MIME spelled the way the server accepts it (`audio/x-wav` → `audio/wav`,
 *   `audio/mp3` → `audio/mpeg`); core folds it into the scratchpad.
 * - Any other type, or something that is not a base64 data URL, is a 400.
 * - A clip over 20MB is a 413 `audio_too_large`, and clips spend the per-request total with the
 *   files and images.
 * - The scratchpad route plays a saved clip inline, typed as audio.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { assistantText, scratchpadDir } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { RuntimeSession } from "@prismshadow/penguin-library-platform/session-manager";
import { adoptSession, fakeSession, uniqueSessionId } from "./fixtures/session.js";
import { apiClient, createTestApp, provisionUser, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT_ID = "listener-default_project";
const TEST_TOTAL_MB = 3;

function recordingFakeSession(sessionId: string, runs: AmspRecord[][]): RuntimeSession {
  return fakeSession(sessionId, {
    async *run(input: AmspRecord[]) {
      runs.push(input);
      yield assistantText("done");
    },
  });
}

const WAV_B64 = Buffer.from("RIFF-WAVE-BYTES").toString("base64");

describe("task input audio clips", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let SID: string;
  let runs: AmspRecord[][];

  beforeAll(async () => {
    t = await createTestApp();
    api = apiClient(t.app, (await provisionUser(t.app, "listener")).cookie);
    t.deps.serverSettingsRepo.setAttachmentMaxMb(2);
    t.deps.serverSettingsRepo.setAttachmentTotalMb(TEST_TOTAL_MB);
  });
  afterAll(async () => {
    await t.cleanup();
  });
  beforeEach(() => {
    SID = uniqueSessionId();
    runs = [];
    adoptSession(t.deps, recordingFakeSession(SID, runs), { projectId: PROJECT_ID });
  });

  it("hands each clip to the Session as a user inline_data record behind the text and images", async () => {
    const res = await api.post(`/api/sessions/${SID}/tasks`, {
      input: [
        { type: "text", text: "what is said here?" },
        { type: "audio", dataUrl: `data:audio/x-wav;base64,${WAV_B64}` },
        { type: "image_url", imageUrl: "https://example.com/a.png" },
        { type: "audio", dataUrl: `data:audio/mp3;base64,${WAV_B64}` },
      ],
    });
    expect(res.status).toBe(202);
    await waitFor(() => runs.length === 1);

    const payloads = runs[0]!.map((m) => m.payload as unknown as Record<string, unknown>);
    expect(payloads.map((p) => p.type)).toEqual([
      "text",
      "inline_data",
      "image_url",
      "inline_data",
    ]);
    expect(payloads[1]).toMatchObject({ role: "user", mime_type: "audio/wav", data: WAV_B64 });
    expect(payloads[3]).toMatchObject({ role: "user", mime_type: "audio/mpeg", data: WAV_B64 });
  });

  it("refuses a clip that is not WAV or MP3, or not a base64 data URL", async () => {
    for (const dataUrl of [
      `data:audio/ogg;base64,${WAV_B64}`,
      "https://example.com/a.wav",
      "data:audio/wav,raw-bytes",
      "data:audio/wav;base64,  ",
      "data:audio/wav;base64,AA==BB==",
      "data:audio/mpeg;base64,AAAAA",
      "data:constructor;base64,AA==",
      `data:audio/wav;base64,penguin-file:upload-00000001.wav`,
    ]) {
      const res = await api.post(`/api/sessions/${SID}/tasks`, {
        input: [{ type: "audio", dataUrl }],
      });
      expect(res.status).toBe(400);
    }
    expect(runs).toHaveLength(0);
  });

  it("a clip over 20MB is a 413 audio_too_large", async () => {
    const oversize = Buffer.alloc(20 * 1024 * 1024 + 1).toString("base64");
    const res = await api.post(`/api/sessions/${SID}/tasks`, {
      input: [{ type: "audio", dataUrl: `data:audio/wav;base64,${oversize}` }],
    });
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("audio_too_large");
    expect(runs).toHaveLength(0);
  });

  it("clips spend the per-request total with the files", async () => {
    const half = Buffer.alloc(Math.floor((TEST_TOTAL_MB * 1024 * 1024) / 2) + 1).toString("base64");
    const res = await api.post(`/api/sessions/${SID}/tasks`, {
      input: [
        {
          type: "file",
          fileName: "a.bin",
          dataUrl: `data:application/octet-stream;base64,${half}`,
        },
        { type: "audio", dataUrl: `data:audio/wav;base64,${half}` },
      ],
    });
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "payload_too_large",
    );
    expect(runs).toHaveLength(0);
  });

  it("the scratchpad route plays a saved clip inline, typed as audio", async () => {
    const dir = path.join(scratchpadDir(t.root, PROJECT_ID, "default_agent"), SID);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "upload-0000000a.wav"), Buffer.from("RIFF"));
    await fs.writeFile(path.join(dir, "upload-0000000b.mp3"), Buffer.from("ID3"));

    const wav = await api.get(`/api/sessions/${SID}/scratchpad/upload-0000000a.wav`);
    expect(wav.status).toBe(200);
    expect(wav.headers.get("content-type")).toBe("audio/wav");
    expect(wav.headers.get("content-disposition")).toBeNull();
    const mp3 = await api.get(`/api/sessions/${SID}/scratchpad/upload-0000000b.mp3`);
    expect(mp3.headers.get("content-type")).toBe("audio/mpeg");
  });
});
