/**
 * `GET /api/sessions/:sessionId/stream-image/:digest`, the image a link on the Web App's live
 * stream names: from the Session channel's table while it holds the bytes, else from the Trace by
 * the hint the table kept.
 *
 * - Given an image the table still holds, the link answers its bytes with its type, an immutable
 *   private cache and nosniff.
 * - Given a user image and a tool screenshot the table let go, each link answers from the
 *   Session's Trace, found by the record's timestamp and the image's digest.
 * - Given a subagent's screenshot the table let go, the link answers from the subagent's own
 *   Trace, found within the Project.
 * - A hint whose record holds no inline copy (a model without vision keeps the input image in
 *   the scratchpad), a hint naming a Session of another Project, a digest never linked, a
 *   malformed digest and a Session without a channel all answer 404 stream_image_not_found.
 * - A caller without access to the Session gets 404 session_not_found and an anonymous one 401.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  imageUrlMessage,
  sessionMeta,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { StreamImages } from "@prismshadow/penguin-library-session/runtime/stream-images";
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

const PROJECT = "streamer-default_project";
const OTHER_PROJECT = "streamer-other_project";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const dataUrl = (mime: string, bytes: Buffer) => `data:${mime};base64,${bytes.toString("base64")}`;
/** A distinct image per call (a different digest), the same type. */
const pngNo = (n: number) => dataUrl("image/png", Buffer.concat([PNG, Buffer.from([n])]));

const at = <M extends AmspRecord>(timestamp: string, record: M): M => ({ ...record, timestamp });

function meta(sessionId: string): AmspRecord {
  return sessionMeta({
    session_id: sessionId,
    provider: "custom",
    model_id: "m1",
    model_context_window: 10_000,
    system_prompt: "sp",
    agent_state: "/tmp/a",
    workspace: "/tmp/w",
    source: "user",
  });
}

describe("stream image links", () => {
  let t: TraceApp;
  let SID: string;
  let CHILD: string;
  let FOREIGN: string;
  const links: Record<string, string> = {};

  const fetchAs = (url: string, user = "streamer") =>
    t.app.request(url, user === "" ? {} : { headers: { [USER_HEADER]: user } });
  const errorCode = async (res: Response) =>
    ((await res.json()) as { error: { code: string } }).error.code;

  beforeAll(async () => {
    t = await makeTraceApp({
      users: [uniqueUser("streamer"), uniqueUser("outsider")],
      access: new StubAccess([{ userId: "streamer", projectId: PROJECT }]),
    });
    SID = uniqueSessionId();
    CHILD = uniqueSessionId();
    FOREIGN = uniqueSessionId();
    t.sessions.insert(sessionRow(SID, { projectId: PROJECT }));

    const sent = at("2026-12-14T10:00:01.000Z", imageUrlMessage(dataUrl("image/png", PNG)));
    const shot = at(
      "2026-12-14T10:00:03.000Z",
      toolCallOutput({
        output: "a shot",
        toolCallId: "t1",
        images: [dataUrl("image/jpeg", JPEG)],
        status: "completed",
      }),
    );
    const childShot = at(
      "2026-12-14T10:00:05.000Z",
      toolCallOutput({
        output: "a child shot",
        toolCallId: "c1",
        images: [pngNo(1)],
        status: "completed",
      }),
    );
    const foreignShot = at(
      "2026-12-14T10:00:06.000Z",
      toolCallOutput({
        output: "elsewhere",
        toolCallId: "f1",
        images: [pngNo(2)],
        status: "completed",
      }),
    );
    await writeTraceFile(t.root, PROJECT, "default_agent", "2026-12-14", SID, 1, [
      meta(SID),
      at("2026-12-14T10:00:00.000Z", userText("look")),
      sent,
      at(
        "2026-12-14T10:00:02.000Z",
        toolCall({ name: "screenshot", arguments: "{}", toolCallId: "t1" }),
      ),
      shot,
    ]);
    await writeTraceFile(t.root, PROJECT, "worker", "2026-12-14", CHILD, 1, [
      meta(CHILD),
      childShot,
    ]);
    await writeTraceFile(t.root, OTHER_PROJECT, "default_agent", "2026-12-14", FOREIGN, 1, [
      meta(FOREIGN),
      foreignShot,
    ]);

    // The table holds one image at a time: each link after the first lets the one before go.
    const images = new StreamImages({ chars: 1, hints: 100 });
    t.streamImages.set(SID, images);
    const linkOf = (record: AmspRecord, origin?: string[]): string => {
      const p = images.link(origin === undefined ? record : { ...record, origin }, SID).payload as {
        image_url?: string;
        images?: string[];
      };
      return p.image_url ?? p.images![0]!;
    };
    links.sent = linkOf(sent);
    links.shot = linkOf(shot);
    links.childShot = linkOf(childShot, [CHILD]);
    links.foreign = linkOf(foreignShot, [FOREIGN]);
    // The echo of a model without vision: its Trace holds a path line, not this image.
    links.notInTrace = linkOf(at("2026-12-14T10:00:07.000Z", imageUrlMessage(pngNo(3))));
    links.held = linkOf(at("2026-12-14T10:00:08.000Z", imageUrlMessage(pngNo(4))));
  });
  afterAll(async () => {
    await t.removeRoot();
  });

  const expectImage = async (url: string, mime: string, bytes: Buffer) => {
    const res = await fetchAs(url);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe(mime);
    expect(res.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await res.arrayBuffer()).equals(bytes)).toBe(true);
  };

  it("answers an image the table still holds", async () => {
    expect(links.held).toMatch(new RegExp(`^/api/sessions/${SID}/stream-image/[0-9a-f]{64}$`));
    await expectImage(links.held!, "image/png", Buffer.concat([PNG, Buffer.from([4])]));
  });

  it("answers a user image and a screenshot the table let go from the Session's Trace", async () => {
    await expectImage(links.sent!, "image/png", PNG);
    await expectImage(links.shot!, "image/jpeg", JPEG);
  });

  it("answers a subagent's screenshot the table let go from the subagent's Trace", async () => {
    await expectImage(links.childShot!, "image/png", Buffer.concat([PNG, Buffer.from([1])]));
  });

  it.each([
    ["an image whose record holds no inline copy", () => links.notInTrace!],
    ["a hint naming a Session of another Project", () => links.foreign!],
    ["a digest never linked", () => `/api/sessions/${SID}/stream-image/${"0".repeat(64)}`],
    ["a malformed digest", () => `/api/sessions/${SID}/stream-image/ABC`],
  ])("%s answers 404 stream_image_not_found", async (_case, url) => {
    const res = await fetchAs(url());
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("stream_image_not_found");
  });

  it("a Session without a channel answers 404 stream_image_not_found", async () => {
    const quiet = uniqueSessionId();
    t.sessions.insert(sessionRow(quiet, { projectId: PROJECT }));
    const digest = links.held!.slice(links.held!.lastIndexOf("/") + 1);
    const res = await fetchAs(`/api/sessions/${quiet}/stream-image/${digest}`);
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("stream_image_not_found");
  });

  it("a caller without access, or without a sign-in, gets no bytes", async () => {
    const denied = await fetchAs(links.held!, "outsider");
    expect(denied.status).toBe(404);
    expect(await errorCode(denied)).toBe("session_not_found");
    expect((await fetchAs(links.held!, "")).status).toBe(401);
  });
});
