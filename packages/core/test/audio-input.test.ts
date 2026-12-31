/**
 * User audio clips (PRFC-0041): the Session's audio fold, and sending a clip the Session
 * recorded by reference.
 *
 * Scenarios:
 *   - Given a model that hears audio and a WAV clip in the input, when the input is folded, then
 *     the clip is saved as `upload-<8hex>.wav`, the user text ends with its `[attached file: …]`
 *     line, and the clip stays as a `penguin-file:` reference right behind the text, ahead of the
 *     image records.
 *   - Given a model that hears no audio, then only the line remains.
 *   - Given an input already holding a reference (a retry, a resume), then nothing is written
 *     again and the line names the existing file.
 *   - Given a clip whose data is not base64, then it is dropped with a line saying so.
 *   - Given a reference, when the record is assembled into a request, then the model receives the
 *     file's bytes — the same bytes on every assembly — and a deleted file, or a model that takes
 *     no audio, becomes one line instead.
 */
import { mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { imageUrlMessage, inlineData, userText } from "@prismshadow/amsp/records";
import type { AmspRecord, TextPayload } from "@prismshadow/amsp/records";
import { audioToScratchpadPaths } from "../src/internal/audio-input.js";
import { modelVisiblePath } from "../src/internal/model-visible-path.js";
import { mergeRecordsToUniMessage } from "../src/llm/index.js";

/** A 44-byte WAV header with no samples: enough bytes to be a file. */
const WAV = Buffer.from("UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=", "base64");

let tmp: string;
let scratchpad: string;

beforeEach(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), "penguin-audio-"));
  scratchpad = path.join(tmp, "scratchpad");
  await mkdir(scratchpad);
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const textOf = (record: AmspRecord) => (record.payload as TextPayload).text;
const typeOf = (record: AmspRecord) => (record.payload as { type: string }).type;

describe("folding user audio into the scratchpad", () => {
  it("saves the clip, names it on the text, and keeps it by reference ahead of the images", async () => {
    const out = await audioToScratchpadPaths(
      [
        userText("what is said here?"),
        imageUrlMessage("penguin-file:upload-0000000a.png"),
        inlineData("user", WAV.toString("base64"), "audio/wav"),
      ],
      scratchpad,
      true,
    );

    const files = await readdir(scratchpad);
    expect(files).toHaveLength(1);
    const name = files[0]!;
    expect(name).toMatch(/^upload-[0-9a-f]{8}\.wav$/);
    expect(await readFile(path.join(scratchpad, name))).toEqual(WAV);

    expect(out.map(typeOf)).toEqual(["text", "inline_data", "image_url"]);
    expect(textOf(out[0]!)).toBe(
      `what is said here?\n\n[attached file: ${modelVisiblePath(path.join(scratchpad, name))}]`,
    );
    expect(out[1]!.payload).toMatchObject({
      role: "user",
      mime_type: "audio/wav",
      data: `penguin-file:${name}`,
    });
  });

  it("keeps only the line on a model that hears no audio", async () => {
    const out = await audioToScratchpadPaths(
      [userText("transcribe it"), inlineData("user", WAV.toString("base64"), "audio/mpeg")],
      scratchpad,
      false,
    );
    const [name] = await readdir(scratchpad);
    expect(name).toMatch(/\.mp3$/);
    expect(out.map(typeOf)).toEqual(["text"]);
    expect(textOf(out[0]!)).toContain(`[attached file: `);
    expect(textOf(out[0]!)).toContain(name!);
  });

  it("does not write a clip already held by reference again", async () => {
    await writeFile(path.join(scratchpad, "upload-0000000b.wav"), WAV);
    const out = await audioToScratchpadPaths(
      [userText("again"), inlineData("user", "penguin-file:upload-0000000b.wav", "audio/wav")],
      scratchpad,
      true,
    );
    expect(await readdir(scratchpad)).toEqual(["upload-0000000b.wav"]);
    expect(textOf(out[0]!)).toContain("upload-0000000b.wav]");
    expect(out[1]!.payload).toMatchObject({ data: "penguin-file:upload-0000000b.wav" });
  });

  it("names a clip once when the text already carries its line", async () => {
    const saved = await audioToScratchpadPaths(
      [userText("again"), inlineData("user", WAV.toString("base64"), "audio/wav")],
      scratchpad,
      true,
    );
    expect(await audioToScratchpadPaths(saved, scratchpad, true)).toEqual(saved);
    expect(await audioToScratchpadPaths(saved, scratchpad, false)).toEqual([saved[0]]);
    expect(await readdir(scratchpad)).toHaveLength(1);
  });

  it("drops a clip whose data is not base64, with a line saying so", async () => {
    const out = await audioToScratchpadPaths(
      [userText("hm"), inlineData("user", "not base64!", "audio/wav")],
      scratchpad,
      true,
    );
    expect(await readdir(scratchpad)).toEqual([]);
    expect(out.map(typeOf)).toEqual(["text"]);
    expect(textOf(out[0]!)).toContain(
      "[an attached audio clip could not be saved and was dropped]",
    );
  });

  it("leaves an input without audio untouched", async () => {
    const input = [userText("hello"), inlineData("assistant", WAV.toString("base64"), "audio/wav")];
    expect(await audioToScratchpadPaths(input, scratchpad, true)).toBe(input);
  });
});

describe("sending a penguin-file: audio clip", () => {
  const itemsOf = (record: AmspRecord, audioInput = true) =>
    mergeRecordsToUniMessage([record], scratchpad, audioInput).content_items;

  it("sends the saved file's bytes, the same bytes on every assembly", async () => {
    await writeFile(path.join(scratchpad, "upload-0000000c.wav"), WAV);
    const record = inlineData("user", "penguin-file:upload-0000000c.wav", "audio/wav");
    const [first] = itemsOf(record);
    const [second] = itemsOf(record);
    expect(first).toEqual({ type: "inline_data.done", data: WAV, mime_type: "audio/wav" });
    // One byte string per file: a retry or a rebuilt history keeps the provider's cached prefix.
    expect((second as { data: Buffer }).data).toBe((first as { data: Buffer }).data);
  });

  it("a file deleted from the scratchpad is sent as one line", async () => {
    await writeFile(path.join(scratchpad, "upload-0000000d.wav"), WAV);
    await unlink(path.join(scratchpad, "upload-0000000d.wav"));
    expect(itemsOf(inlineData("user", "penguin-file:upload-0000000d.wav", "audio/wav"))).toEqual([
      {
        type: "text.done",
        text: "[attached audio unavailable: upload-0000000d.wav is no longer in the session scratchpad]",
      },
    ]);
  });

  it("a model that takes no audio gets a line instead of the clip", async () => {
    await writeFile(path.join(scratchpad, "upload-0000000e.wav"), WAV);
    expect(
      itemsOf(inlineData("user", "penguin-file:upload-0000000e.wav", "audio/wav"), false),
    ).toEqual([
      {
        type: "text.done",
        text: "[attached audio not sent: this model does not take audio input]",
      },
    ]);
  });
});
