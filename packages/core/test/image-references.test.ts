/**
 * Sending an image the Session recorded by reference (`penguin-file:<name>`): GenerativeModel
 * encodes the file it names in the Session scratchpad when it assembles the request.
 *
 * Scenarios:
 *   - Given a reference to a saved image, when the record is assembled into a request, then the
 *     model receives the file's bytes as a data URL, typed by the bytes rather than the name.
 *   - Given the file was deleted from the scratchpad (here: before a resumed Session's history
 *     is rebuilt), when the next request goes out, then the picture becomes one line saying it
 *     is unavailable and the run completes.
 *   - Given a reference that would reach outside the scratchpad — a relative path, or a
 *     symlink in the scratchpad pointing elsewhere — then nothing is read and the line is sent.
 *   - Given an http(s) URL or an old Trace's inline data URL, then it is sent as it is.
 */
import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assistantText, imageUrlMessage, userText } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { mergeRecordsToUniMessage } from "../src/llm/index.js";
import { ContextEngine } from "../src/engine/context-engine.js";
import {
  allowAll,
  collect,
  fakeEnvironment,
  modelConfig,
  recordingModel,
} from "./helpers/prompt-cache/index.js";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

let tmp: string;
let scratchpad: string;

beforeEach(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), "penguin-imageref-"));
  scratchpad = path.join(tmp, "scratchpad");
  await mkdir(scratchpad);
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

/** The content items one record becomes when assembled against the scratchpad. */
const itemsOf = (record: AmspRecord, dir: string | undefined = scratchpad) =>
  mergeRecordsToUniMessage([record], dir).content_items;

describe("sending a penguin-file: image", () => {
  it("sends the saved file's bytes as a data URL, typed by its bytes", async () => {
    // Named .bin, as the fold names an image whose mime it did not know: the bytes decide.
    await writeFile(path.join(scratchpad, "upload-00000001.bin"), PNG);
    expect(itemsOf(imageUrlMessage("penguin-file:upload-00000001.bin"))).toEqual([
      { type: "image_url.done", image_url: `data:image/png;base64,${PNG.toString("base64")}` },
    ]);
  });

  it("a file deleted from the scratchpad is sent as one line, and the run completes", async () => {
    await writeFile(path.join(scratchpad, "upload-00000002.png"), PNG);
    const history = [
      userText("what is this?"),
      imageUrlMessage("penguin-file:upload-00000002.png"),
      assistantText("A pixel."),
    ];
    await unlink(path.join(scratchpad, "upload-00000002.png"));

    const { model, requests } = recordingModel(modelConfig({ scratchpadDir: scratchpad }), [
      { text: "It is gone, but go on." },
    ]);
    model.setHistory(history);
    const engine = new ContextEngine({ llm: model, environment: fakeEnvironment });
    const out = await collect(engine.run([userText("look again")], { approve: allowAll }));

    const sent = JSON.stringify(requests[0]!.wire);
    expect(sent).toContain(
      "[attached image unavailable: upload-00000002.png is no longer in the session scratchpad]",
    );
    expect(sent).not.toContain('"image"');
    const end = out.findLast((r) => (r.payload as { type?: string }).type === "request_end");
    expect((end!.payload as { status: string }).status).toBe("completed");
  });

  it("never reads outside the scratchpad: a relative path or a symlink out reads as gone", async () => {
    await writeFile(path.join(tmp, "secret.png"), PNG);
    await symlink(path.join(tmp, "secret.png"), path.join(scratchpad, "upload-00000003.png"));
    for (const url of ["penguin-file:../secret.png", "penguin-file:upload-00000003.png"]) {
      const [item] = itemsOf(imageUrlMessage(url));
      expect(item!.type).toBe("text.done");
    }
    // No scratchpad at all (a request outside any Session): the same line.
    expect(itemsOf(imageUrlMessage("penguin-file:upload-00000001.png"), undefined)[0]!.type).toBe(
      "text.done",
    );
  });

  it("an http(s) URL and an old Trace's inline data URL go as they are", () => {
    for (const url of [
      "https://example.com/a.png",
      `data:image/png;base64,${PNG.toString("base64")}`,
    ]) {
      expect(itemsOf(imageUrlMessage(url))).toEqual([{ type: "image_url.done", image_url: url }]);
    }
  });
});
