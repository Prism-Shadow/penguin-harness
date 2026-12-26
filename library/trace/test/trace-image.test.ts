/**
 * Images by reference on windowed history pages, and the route that serves them,
 * `GET /api/sessions/:sessionId/trace-image?file=&ordinal=[&i=]`.
 *
 * - Given a Trace holding a user image and a tool output with two screenshots, a windowed
 *   page carries route URLs in their place, and each URL answers exactly that image's bytes
 *   with its type, an immutable private cache and nosniff.
 * - The parameterless full read still carries every data URL.
 * - An image type the route does not serve (SVG) stays inline on the windowed page.
 * - A caller without access to the Session gets 404 session_not_found and an anonymous one
 *   401; neither gets the bytes.
 * - A record without an image, a slot past the end, an ordinal past the end and an unknown
 *   file answer 404 trace_image_not_found; missing or malformed parameters answer 400.
 * - Given a Trace whose user images are recorded as scratchpad references (`penguin-file:`),
 *   a windowed page carries route URLs for them and each answers the file's bytes, read from
 *   that Session's own scratchpad; the full read keeps the references as recorded.
 * - A reference that resolves outside the Session's scratchpad (a symlink out, a relative
 *   path), a file that is gone, and bytes that are no raster image answer 404 — never bytes.
 * - The same image is served by its file name (`?name=`, the Agent API's form where a record has
 *   no position), revalidated rather than immutable, under the same refusals.
 */
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assistantText,
  imageUrlMessage,
  requestBegin,
  requestEnd,
  scratchpadDir,
  sessionMeta,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { HistoryMessage } from "../src/trace.js";
import { writeTraceFile } from "./helpers.js";
import {
  makeTraceApp,
  sessionRow,
  StubAccess,
  uniqueSessionId,
  uniqueUser,
  USER_HEADER,
} from "./route-app.js";
import type { TraceApp } from "./route-app.js";

const PROJECT = "imager-default_project";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
const dataUrl = (mime: string, bytes: Buffer) => `data:${mime};base64,${bytes.toString("base64")}`;

type Payload = { type?: string; text?: string; image_url?: string; images?: string[] };
const payloadOf = (m: AmspRecord | HistoryMessage) => m.payload as Payload;

describe("images by reference", () => {
  let t: TraceApp;
  let SID: string;

  beforeAll(async () => {
    t = await makeTraceApp({
      users: [uniqueUser("imager"), uniqueUser("outsider")],
      access: new StubAccess([{ userId: "imager", projectId: PROJECT }]),
    });
    SID = uniqueSessionId();
    t.sessions.insert(sessionRow(SID, { projectId: PROJECT }));
    await writeTraceFile(t.root, PROJECT, "default_agent", "2026-09-01", SID, 1, [
      sessionMeta({
        session_id: SID,
        provider: "custom",
        model_id: "m1",
        model_context_window: 10_000,
        system_prompt: "sp",
        agent_state: "/tmp/a",
        workspace: "/tmp/w",
        source: "user",
      }),
      userText("look at these"), // 1
      imageUrlMessage(dataUrl("image/png", PNG)), // 2
      imageUrlMessage(dataUrl("image/svg+xml", SVG)), // 3
      requestBegin(), // 4
      toolCall({ name: "browser_screenshot", arguments: "{}", toolCallId: "t1" }), // 5
      toolCallOutput({
        output: "two shots",
        toolCallId: "t1",
        images: [dataUrl("image/jpeg", JPEG), dataUrl("image/png", PNG)],
        status: "completed",
      }), // 6
      assistantText("done"), // 7
      requestEnd("completed"), // 8
    ]);
  });
  afterAll(async () => {
    await t.removeRoot();
  });

  const tailPage = async (): Promise<HistoryMessage[]> => {
    const res = await t.app.request(`/api/sessions/${SID}/messages?tailLimit=20`, {
      headers: { [USER_HEADER]: "imager" },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { messages: HistoryMessage[] };
    return body.messages;
  };
  const errorCode = async (res: Response) =>
    ((await res.json()) as { error: { code: string } }).error.code;

  it("a windowed page carries URLs that answer each image's bytes, immutable and typed", async () => {
    const messages = await tailPage();
    const userImage = payloadOf(messages[2]!);
    const output = payloadOf(messages.find((m) => payloadOf(m).type === "tool_call_output")!);
    expect(userImage.image_url).toBe(`/api/sessions/${SID}/trace-image?file=1&ordinal=2`);
    expect(output.images).toEqual([
      `/api/sessions/${SID}/trace-image?file=1&ordinal=6&i=0`,
      `/api/sessions/${SID}/trace-image?file=1&ordinal=6&i=1`,
    ]);

    const served = [
      [userImage.image_url!, "image/png", PNG],
      [output.images![0]!, "image/jpeg", JPEG],
      [output.images![1]!, "image/png", PNG],
    ] as const;
    for (const [url, mime, bytes] of served) {
      const res = await t.app.request(url, { headers: { [USER_HEADER]: "imager" } });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe(mime);
      expect(res.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(Buffer.from(await res.arrayBuffer()).equals(bytes)).toBe(true);
    }
  });

  it("the full read keeps every image inline", async () => {
    const res = await t.app.request(`/api/sessions/${SID}/messages`, {
      headers: { [USER_HEADER]: "imager" },
    });
    const { messages } = (await res.json()) as { messages: HistoryMessage[] };
    expect(payloadOf(messages[2]!).image_url).toBe(dataUrl("image/png", PNG));
    expect(payloadOf(messages[6]!).images).toEqual([
      dataUrl("image/jpeg", JPEG),
      dataUrl("image/png", PNG),
    ]);
  });

  it("an image type the route does not serve stays inline, and its slot is not served", async () => {
    const messages = await tailPage();
    expect(payloadOf(messages[3]!).image_url).toBe(dataUrl("image/svg+xml", SVG));
    const res = await t.app.request(`/api/sessions/${SID}/trace-image?file=1&ordinal=3`, {
      headers: { [USER_HEADER]: "imager" },
    });
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("trace_image_not_found");
  });

  it("a caller without access, or without a sign-in, gets no bytes", async () => {
    const url = `/api/sessions/${SID}/trace-image?file=1&ordinal=2`;
    const denied = await t.app.request(url, { headers: { [USER_HEADER]: "outsider" } });
    expect(denied.status).toBe(404);
    expect(await errorCode(denied)).toBe("session_not_found");
    const anonymous = await t.app.request(url);
    expect(anonymous.status).toBe(401);
  });

  it.each([
    ["a record without an image", "file=1&ordinal=1"],
    ["a user image asked for as a tool slot", "file=1&ordinal=2&i=0"],
    ["a tool output asked for without a slot", "file=1&ordinal=6"],
    ["a slot past the end", "file=1&ordinal=6&i=2"],
    ["an ordinal past the end", "file=1&ordinal=99"],
    ["an unknown file", "file=2&ordinal=2"],
  ])("%s answers 404 trace_image_not_found", async (_case, query) => {
    const res = await t.app.request(`/api/sessions/${SID}/trace-image?${query}`, {
      headers: { [USER_HEADER]: "imager" },
    });
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("trace_image_not_found");
  });

  it.each([
    ["no file", "ordinal=2"],
    ["no ordinal", "file=1"],
    ["file 0", "file=0&ordinal=2"],
    ["a negative ordinal", "file=1&ordinal=-1"],
    ["a non-numeric slot", "file=1&ordinal=6&i=x"],
    ["a path in file", "file=..%2F1&ordinal=2"],
  ])("%s answers 400", async (_case, query) => {
    const res = await t.app.request(`/api/sessions/${SID}/trace-image?${query}`, {
      headers: { [USER_HEADER]: "imager" },
    });
    expect(res.status).toBe(400);
  });
});

describe("images recorded by scratchpad reference", () => {
  let t: TraceApp;
  let SID: string;

  beforeAll(async () => {
    t = await makeTraceApp({
      users: [uniqueUser("imager")],
      access: new StubAccess([{ userId: "imager", projectId: PROJECT }]),
    });
    SID = uniqueSessionId();
    t.sessions.insert(sessionRow(SID, { projectId: PROJECT }));
    const scratchpad = path.join(scratchpadDir(t.root, PROJECT, "default_agent"), SID);
    await mkdir(scratchpad, { recursive: true });
    await writeFile(path.join(scratchpad, "upload-0000aaaa.png"), PNG);
    await writeFile(path.join(scratchpad, "upload-0000bbbb.png"), SVG);
    await writeFile(path.join(t.root, "outside.png"), PNG);
    await symlink(path.join(t.root, "outside.png"), path.join(scratchpad, "upload-0000cccc.png"));
    await writeTraceFile(t.root, PROJECT, "default_agent", "2026-09-01", SID, 1, [
      sessionMeta({
        session_id: SID,
        provider: "custom",
        model_id: "m1",
        model_context_window: 10_000,
        system_prompt: "sp",
        agent_state: "/tmp/a",
        workspace: "/tmp/w",
        source: "user",
      }),
      userText("look at these"), // 1
      imageUrlMessage("penguin-file:upload-0000aaaa.png"), // 2: a saved upload
      imageUrlMessage("penguin-file:upload-0000bbbb.png"), // 3: bytes that are no raster image
      imageUrlMessage("penguin-file:upload-0000cccc.png"), // 4: a symlink out of the scratchpad
      imageUrlMessage("penguin-file:upload-0000dddd.png"), // 5: deleted
      imageUrlMessage("penguin-file:../outside.png"), // 6: not a bare file name
      assistantText("done"), // 7
    ]);
  });
  afterAll(async () => {
    await t.removeRoot();
  });

  const get = (url: string) => t.app.request(url, { headers: { [USER_HEADER]: "imager" } });

  it("a windowed page references each one and the route answers the file's bytes", async () => {
    const res = await get(`/api/sessions/${SID}/messages?tailLimit=20`);
    const { messages } = (await res.json()) as { messages: HistoryMessage[] };
    expect(messages.slice(2, 7).map((m) => payloadOf(m).image_url)).toEqual([
      `/api/sessions/${SID}/trace-image?file=1&ordinal=2`,
      `/api/sessions/${SID}/trace-image?file=1&ordinal=3`,
      `/api/sessions/${SID}/trace-image?file=1&ordinal=4`,
      `/api/sessions/${SID}/trace-image?file=1&ordinal=5`,
      "penguin-file:../outside.png",
    ]);

    const image = await get(`/api/sessions/${SID}/trace-image?file=1&ordinal=2`);
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(image.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await image.arrayBuffer()).equals(PNG)).toBe(true);
  });

  it("the full read keeps the references as recorded", async () => {
    const res = await get(`/api/sessions/${SID}/messages`);
    const { messages } = (await res.json()) as { messages: HistoryMessage[] };
    expect(payloadOf(messages[2]!).image_url).toBe("penguin-file:upload-0000aaaa.png");
  });

  it.each([
    ["bytes that are no raster image", 3],
    ["a symlink out of the scratchpad", 4],
    ["a file that is gone", 5],
    ["a reference that is not a bare file name", 6],
  ])("%s answers 404 trace_image_not_found", async (_case, ordinal) => {
    const res = await get(`/api/sessions/${SID}/trace-image?file=1&ordinal=${ordinal}`);
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "trace_image_not_found",
    );
  });

  it("the route serves it by file name too, under the same refusals", async () => {
    const image = await get(`/api/sessions/${SID}/trace-image?name=upload-0000aaaa.png`);
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(image.headers.get("cache-control")).toBe("private, no-cache");
    expect(Buffer.from(await image.arrayBuffer()).equals(PNG)).toBe(true);
    for (const name of [
      "upload-0000bbbb.png",
      "upload-0000cccc.png",
      "upload-0000dddd.png",
      "../outside.png",
    ]) {
      const res = await get(`/api/sessions/${SID}/trace-image?name=${encodeURIComponent(name)}`);
      expect(res.status).toBe(404);
    }
    const both = await get(
      `/api/sessions/${SID}/trace-image?name=upload-0000aaaa.png&file=1&ordinal=2`,
    );
    expect(both.status).toBe(400);
  });
});
