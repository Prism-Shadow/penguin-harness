/**
 * The audio fold every Session input goes through, whatever the model (PRFC-0041): each user
 * audio clip is written to the Session scratchpad and named by an `[attached file: …]` line on
 * the user text — the line a file attachment gets, so a model that hears no audio still has the
 * file to open with its tools, and the Web App draws it as the attachment it is.
 *
 *   - an `inline_data` user record with an `audio/*` MIME and base64 `data` is written as
 *     `upload-<8hex>.<ext>` (wav / mp3, else bin);
 *   - one already spelled as a `penguin-file:` reference (a retried or resumed input, or one the
 *     host had saved ahead of the run) names its file in the scratchpad and is not written again,
 *     and gets no second line when a user text already carries it.
 *
 * `keepAudio` is whether the model hears audio itself. With it each record stays, as a
 * `penguin-file:<name>` reference (resolved back into bytes when the record is sent, see
 * llm/audio-references.ts), placed right behind the text that carries the lines — in front of
 * any image records the image fold placed there. Without it the records are removed.
 *
 * A scratchpad that cannot be written to throws and ends the run, as the image fold does,
 * rather than carrying on without what the sender attached. Returns the input unchanged when it
 * carries no audio.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { attachedFileLine } from "@prismshadow/amsp/markers";
import {
  imageFileReference,
  inputAudioExtension,
  isUserAudioRecord,
  parseAudioFileReference,
} from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { modelVisiblePath } from "./model-visible-path.js";
import { appendAttachmentLines, attachmentAnchor } from "./session-support.js";

/** Stands in for a clip whose `data` is neither base64 nor a well-formed reference. */
const AUDIO_DROPPED_NOTE = "[an attached audio clip could not be saved and was dropped]";

/** Writes `bytes` to `dir` under a fresh `upload-<8hex>.<ext>` name and returns the name. */
async function writeUpload(dir: string, ext: string, bytes: Buffer): Promise<string> {
  await fs.mkdir(dir, { recursive: true });
  for (;;) {
    const name = `upload-${randomBytes(4).toString("hex")}.${ext}`;
    try {
      await fs.writeFile(path.join(dir, name), bytes, { flag: "wx" });
      return name;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
}

/** Whether `msg` is a user text with `line` as one of its lines. */
function userTextHasLine(msg: AmspRecord, line: string): boolean {
  const p = msg.payload as { type?: string; role?: string; text?: string };
  return p.type === "text" && p.role === "user" && (p.text ?? "").split("\n").includes(line);
}

export async function audioToScratchpadPaths(
  input: AmspRecord[],
  dir: string,
  keepAudio = false,
): Promise<AmspRecord[]> {
  if (!input.some(isUserAudioRecord)) return input;

  const lines: string[] = [];
  const kept: AmspRecord[] = [];
  for (const msg of input) {
    if (!isUserAudioRecord(msg)) continue;
    const { data, mime_type } = msg.payload;
    let name = parseAudioFileReference(data);
    if (name === null) {
      if (!/^[A-Za-z0-9+/=\s]+$/.test(data)) {
        lines.push(AUDIO_DROPPED_NOTE);
        continue;
      }
      name = await writeUpload(dir, inputAudioExtension(mime_type), Buffer.from(data, "base64"));
    }
    const line = attachedFileLine(modelVisiblePath(path.join(dir, name)));
    if (!input.some((m) => userTextHasLine(m, line))) lines.push(line);
    kept.push({ ...msg, payload: { ...msg.payload, data: imageFileReference(name) } });
  }

  const rest = input.filter((m) => !isUserAudioRecord(m));
  const withLines = appendAttachmentLines(rest, lines);
  if (!keepAudio || kept.length === 0) return withLines;
  const anchor = attachmentAnchor(rest);
  const at = anchor === -1 ? withLines.length : anchor + 1;
  return [...withLines.slice(0, at), ...kept, ...withLines.slice(at)];
}
