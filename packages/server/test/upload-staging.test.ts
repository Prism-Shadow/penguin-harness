/**
 * Composer upload staging: each attachment goes up on its own (POST /api/me/uploads) and the
 * message names it by `uploadId`.
 *
 * - An image staged on its own reaches the run as the very bytes that were uploaded, and the
 *   staged copy is gone once the message is accepted.
 * - A staged file lands in the Session scratchpad as an attached file, exactly as an inline one.
 * - Given a staged file consumed by a numbered send, when the same request arrives again,
 *   it gets the original 202 without a second file or run.
 * - A refused message keeps its staged uploads, so sending the same draft again works.
 * - A steering message names staged images and files the same way.
 * - An image over the image ceiling is refused while it uploads, with nothing left staged.
 * - An upload whose connection drops midway is answered as a bad request, with nothing left
 *   staged and no unhandled server error.
 * - More images than one message may carry are refused before anything runs.
 * - An upload that is gone (removed, expired) or belongs to someone else is "upload_missing",
 *   never another user's bytes.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { assistantText, scratchpadDir } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { RuntimeSession } from "@prismshadow/penguin-library-platform/session-manager";
import {
  INLINE_IMAGE_MAX_BYTES,
  MAX_IMAGE_COUNT,
} from "@prismshadow/penguin-library-setting/attachment-limits";
import { adoptSession, fakeSession, uniqueSessionId } from "./fixtures/session.js";
import { apiClient, createTestApp, provisionUser, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT_ID = "stager-default_project";

/** A tiny PNG's leading bytes plus some payload: what an image upload carries. */
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

function recordingFakeSession(sessionId: string, runs: AmspRecord[][]): RuntimeSession {
  return fakeSession(sessionId, {
    async *run(input: AmspRecord[]) {
      runs.push(input);
      yield assistantText("done");
    },
  });
}

function parkingFakeSession(sessionId: string, until: Promise<void>): RuntimeSession {
  return fakeSession(sessionId, {
    async *run() {
      await until;
      yield assistantText("done");
    },
  });
}

const imageUrlsOf = (input: AmspRecord[]): string[] =>
  input
    .map((m) => m.payload as { type?: string; image_url?: string })
    .filter((p) => p.type === "image_url")
    .map((p) => p.image_url!);

const promptText = (input: AmspRecord[]): string =>
  input
    .map((m) => (m.payload as { text?: string }).text ?? "")
    .filter(Boolean)
    .join("\n");

describe("staged uploads", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let other: ReturnType<typeof apiClient>;
  let SID: string;
  let runs: AmspRecord[][];

  async function stage(
    client: ReturnType<typeof apiClient>,
    bytes: Uint8Array,
    kind: "image" | "file",
    name: string,
    type: string,
  ): Promise<{ uploadId: string; size: number }> {
    const q = new URLSearchParams({ kind, name, type });
    const res = await client.upload(`/api/me/uploads?${q}`, bytes);
    expect(res.status).toBe(201);
    return (await res.json()) as { uploadId: string; size: number };
  }

  /** Every file under the staging root, whoever staged it. */
  async function stagedFiles(): Promise<string[]> {
    const root = path.join(t.root, "uploads");
    const users = await fs.readdir(root).catch(() => [] as string[]);
    const all: string[] = [];
    for (const u of users) all.push(...(await fs.readdir(path.join(root, u))));
    return all;
  }

  beforeAll(async () => {
    t = await createTestApp();
    api = apiClient(t.app, (await provisionUser(t.app, "stager")).cookie);
    other = apiClient(t.app, (await provisionUser(t.app, "bystander")).cookie);
  });
  afterAll(async () => {
    await t.cleanup();
  });
  beforeEach(async () => {
    SID = uniqueSessionId();
    runs = [];
    adoptSession(t.deps, recordingFakeSession(SID, runs), { projectId: PROJECT_ID });
    await fs.rm(path.join(t.root, "uploads"), { recursive: true, force: true });
  });

  it("runs a staged image as the bytes that were uploaded, then forgets the staged copy", async () => {
    const { uploadId, size } = await stage(api, PNG, "image", "shot.png", "image/png");
    expect(size).toBe(PNG.length);

    const res = await api.post(`/api/sessions/${SID}/tasks`, {
      input: [
        { type: "text", text: "what is this" },
        { type: "image_url", uploadId },
      ],
    });
    expect(res.status).toBe(202);
    await waitFor(() => runs.length === 1);
    expect(imageUrlsOf(runs[0]!)).toEqual([
      `data:image/png;base64,${Buffer.from(PNG).toString("base64")}`,
    ]);
    expect(await stagedFiles()).toEqual([]);
  });

  it("lands a staged file in the Session scratchpad as an attached file", async () => {
    const bytes = new TextEncoder().encode("col1,col2\n1,2\n");
    const { uploadId } = await stage(api, bytes, "file", "results.csv", "text/csv");

    const res = await api.post(`/api/sessions/${SID}/tasks`, {
      input: [
        { type: "text", text: "summarize" },
        { type: "file", fileName: "results.csv", uploadId },
      ],
    });
    expect(res.status).toBe(202);
    await waitFor(() => runs.length === 1);
    const file = path.join(scratchpadDir(t.root, PROJECT_ID, "default_agent"), SID, "results.csv");
    expect(await fs.readFile(file, "utf8")).toBe("col1,col2\n1,2\n");
    expect(promptText(runs[0]!)).toContain("[attached file: ");
  });

  it("replays a send after its upload is consumed without another file or run", async () => {
    const bytes = new TextEncoder().encode("notes");
    const { uploadId } = await stage(api, bytes, "file", "notes.txt", "text/plain");
    const body = {
      clientRequestId: "with-file",
      input: [{ type: "file", fileName: "notes.txt", uploadId }],
    };
    const pathToTask = `/api/sessions/${SID}/tasks`;
    const first = await api.post(pathToTask, body);
    expect(first.status).toBe(202);
    await waitFor(() => runs.length === 1);
    expect(await stagedFiles()).toEqual([]);
    const replay = await api.post(pathToTask, body);
    expect(replay.status).toBe(202);
    expect(await replay.json()).toEqual(await first.json());
    const dir = path.join(scratchpadDir(t.root, PROJECT_ID, "default_agent"), SID);
    expect(await fs.readdir(dir)).toEqual(["notes.txt"]);
    expect(runs).toHaveLength(1);
  });

  it("keeps the staged uploads of a refused message, so the same draft sends on retry", async () => {
    let release!: () => void;
    const busy = uniqueSessionId();
    adoptSession(
      t.deps,
      parkingFakeSession(
        busy,
        new Promise<void>((r) => {
          release = r;
        }),
      ),
      { projectId: PROJECT_ID },
    );
    expect(
      (await api.post(`/api/sessions/${busy}/tasks`, { input: [{ type: "text", text: "go" }] }))
        .status,
    ).toBe(202);
    const { uploadId } = await stage(api, PNG, "image", "a.png", "image/png");

    const refused = await api.post(`/api/sessions/${busy}/tasks`, {
      input: [{ type: "image_url", uploadId }],
    });
    expect(refused.status).toBe(409);
    expect((await stagedFiles()).length).toBe(2); // the bytes and their description

    release();
    // Sent again, to an idle Session, the same reference still resolves.
    const retried = await api.post(`/api/sessions/${SID}/tasks`, {
      input: [{ type: "image_url", uploadId }],
    });
    expect(retried.status).toBe(202);
    await waitFor(() => runs.length === 1);
    expect(imageUrlsOf(runs[0]!)).toHaveLength(1);
  });

  it("delivers a steering message's staged image and file", async () => {
    let release!: () => void;
    const steered: AmspRecord[][] = [];
    const busy = uniqueSessionId();
    adoptSession(
      t.deps,
      fakeSession(busy, {
        async *run() {
          await new Promise<void>((r) => {
            release = r;
          });
          yield assistantText("done");
        },
        steer(input: AmspRecord[]) {
          steered.push(input);
          return true;
        },
      }),
      { projectId: PROJECT_ID },
    );
    expect(
      (await api.post(`/api/sessions/${busy}/tasks`, { input: [{ type: "text", text: "go" }] }))
        .status,
    ).toBe(202);
    const image = await stage(api, PNG, "image", "b.png", "image/png");
    const file = await stage(api, new TextEncoder().encode("notes"), "file", "n.txt", "text/plain");

    const res = await api.post(`/api/sessions/${busy}/steer`, {
      text: "also this",
      images: [{ uploadId: image.uploadId }],
      files: [{ fileName: "n.txt", uploadId: file.uploadId }],
    });
    expect(res.status).toBe(202);
    await waitFor(() => steered.length === 1);
    expect(imageUrlsOf(steered[0]!)).toEqual([
      `data:image/png;base64,${Buffer.from(PNG).toString("base64")}`,
    ]);
    expect(promptText(steered[0]!)).toContain("n.txt]");
    expect(await stagedFiles()).toEqual([]);
    release();
  });

  it("refuses an image over the image ceiling while it uploads, leaving nothing staged", async () => {
    const q = new URLSearchParams({ kind: "image", name: "huge.png", type: "image/png" });
    const res = await api.upload(
      `/api/me/uploads?${q}`,
      new Uint8Array(INLINE_IMAGE_MAX_BYTES + 1),
    );
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("image_too_large");
    expect(await stagedFiles()).toEqual([]);
  });

  it("answers an upload cut off midway as a bad request, leaving nothing staged", async () => {
    const q = new URLSearchParams({ kind: "image", name: "cut.jpg", type: "image/jpeg" });
    let sent = false;
    const cut = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (!sent) {
          sent = true;
          controller.enqueue(PNG);
          return;
        }
        controller.error(new Error("aborted"));
      },
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await api.upload(`/api/me/uploads?${q}`, cut, 64 * 1024);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("bad_request");
      expect(logged.mock.calls.flat().join(" ")).not.toContain("Unhandled exception");
    } finally {
      logged.mockRestore();
    }
    expect(await stagedFiles()).toEqual([]);
  });

  it("refuses more images than one message may carry before anything runs", async () => {
    const { uploadId } = await stage(api, PNG, "image", "c.png", "image/png");
    const inline = `data:image/png;base64,${Buffer.from(PNG).toString("base64")}`;
    const res = await api.post(`/api/sessions/${SID}/tasks`, {
      input: [
        { type: "image_url", uploadId },
        ...Array.from({ length: MAX_IMAGE_COUNT }, () => ({ type: "image_url", imageUrl: inline })),
      ],
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("too_many_images");
    expect(runs).toEqual([]);
  });

  it("answers upload_missing for a removed upload and for someone else's", async () => {
    const mine = await stage(api, PNG, "image", "d.png", "image/png");
    const theirs = await stage(other, PNG, "image", "e.png", "image/png");
    expect((await api.delete(`/api/me/uploads/${mine.uploadId}`)).status).toBe(204);

    for (const uploadId of [mine.uploadId, theirs.uploadId]) {
      const res = await api.post(`/api/sessions/${SID}/tasks`, {
        input: [{ type: "image_url", uploadId }],
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("upload_missing");
    }
    expect(runs).toEqual([]);
  });
});
