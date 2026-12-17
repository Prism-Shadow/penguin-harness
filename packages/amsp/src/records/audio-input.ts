/**
 * Audio a person attaches to a message: the types a Session takes as audio input, and the record
 * it keeps of one.
 *
 * Only WAV and MP3 are taken: the formats every audio endpoint MMSP sends to accepts (OpenRouter
 * names only `wav` and `mp3`; OpenAI also reads M4A, WebM and Ogg; Gemini reads both), so whether
 * a clip can go out depends on the model's audio switch alone, never on which endpoint the row
 * routes to. Anything else stays an ordinary file attachment.
 *
 * The record is an `inline_data` user message whose `data` is base64 when the clip arrives and,
 * once core's Session has written it to the scratchpad, a `penguin-file:<name>` reference to that
 * file — the spelling PRFC-0040 gives an image record (see image-reference.ts). `:` is not in the
 * base64 alphabet, so the two spellings never collide.
 *
 * Docs: packages/docs/content/amsp-records.{zh,en}.md; design PRFC-0041.
 */
import type { AmspRecord, InlineDataPayload } from "./types.js";
import { isImageFileReference, parseImageFileReference } from "./image-reference.js";

/** MIME spellings of the two input audio types, each mapped to the one this package writes. */
const INPUT_AUDIO_TYPES: Record<string, "audio/wav" | "audio/mpeg"> = {
  "audio/wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/x-wav": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/mpeg": "audio/mpeg",
  "audio/mp3": "audio/mpeg",
};

/** The largest audio clip a message may carry, decoded. */
export const INPUT_AUDIO_MAX_MB = 20;
export const INPUT_AUDIO_MAX_BYTES = INPUT_AUDIO_MAX_MB * 1024 * 1024;

/** The input audio type `mime` names (parameters ignored, any case), or null for one not taken. */
export function inputAudioMime(mime: string): "audio/wav" | "audio/mpeg" | null {
  const key = mime.split(";")[0]!.trim().toLowerCase();
  return Object.hasOwn(INPUT_AUDIO_TYPES, key) ? INPUT_AUDIO_TYPES[key]! : null;
}

/** The file extension an input audio type is written with. */
export function inputAudioExtension(mime: string): string {
  const type = inputAudioMime(mime);
  return type === "audio/wav" ? "wav" : type === "audio/mpeg" ? "mp3" : "bin";
}

/** Whether `msg` is a user audio record (base64 or a scratchpad reference). */
export function isUserAudioRecord(msg: AmspRecord): msg is AmspRecord<InlineDataPayload> {
  if (msg.type !== "model_msg") return false;
  const p = msg.payload as Partial<InlineDataPayload>;
  return (
    p.type === "inline_data" &&
    p.role === "user" &&
    typeof p.mime_type === "string" &&
    p.mime_type.toLowerCase().startsWith("audio/") &&
    typeof p.data === "string"
  );
}

/** Whether an `inline_data` record's `data` is spelled as a scratchpad reference (well-formed or not). */
export const isAudioFileReference = isImageFileReference;

/** The file name an `inline_data` record's `data` names in the scratchpad, or null when it is not one. */
export const parseAudioFileReference = parseImageFileReference;
