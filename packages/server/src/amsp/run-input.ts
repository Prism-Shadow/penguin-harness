/**
 * The input of an Agent API run, as `POST …/runs` and `POST …/sessions/:id/tasks` take it:
 * `input` is a string, or text, `image_url` and audio `inline_data` items, and becomes the run's
 * user messages — texts first, then images, then audio, as the composer submits them.
 */
import { isAbsolute } from "node:path";
import {
  imageUrlMessage,
  inlineData,
  inputAudioMime,
  INPUT_AUDIO_MAX_BYTES,
  INPUT_AUDIO_MAX_MB,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { audioBase64 } from "./audio-input.js";
import { badRequest, optionalString } from "../http/validate.js";
import {
  INLINE_IMAGE_MAX_BYTES,
  INLINE_IMAGE_MAX_MB,
} from "@prismshadow/penguin-library-setting/attachment-limits";

/** Both routes can continue a Session. Only a new Session can choose its workspace. */
export function parseRunRequest(
  body: Record<string, unknown>,
  sessionId: string | undefined,
  totalImageBytes: number,
): { input: AmspRecord[]; workspace: string | undefined } {
  if (sessionId !== undefined && body.workspace !== undefined) {
    throw badRequest("workspace can only be set when starting a new Session.");
  }
  const workspace = optionalString(body, "workspace", { minLen: 1, maxLen: 4096 });
  if (workspace !== undefined && !isAbsolute(workspace)) {
    throw badRequest("workspace must be an absolute path on the server.");
  }
  return { input: parseRunInput(body.input, totalImageBytes), workspace };
}

/**
 * A base64 `data:` URL of an image: an `image/*` MIME, the `;base64,` marker, a non-empty body.
 * The same shape the tasks route admits, narrowed to images: the API takes no files in v1.
 */
const IMAGE_DATA_URL = /^data:image\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+$/;

/** Decoded size of a base64 data URL, from its length (padding and whitespace carry no bytes). */
function dataUrlBytes(url: string): number {
  const payload = url.slice(url.indexOf(",") + 1).replace(/[=\s]+/g, "");
  return Math.floor((payload.length * 3) / 4);
}

/**
 * `input` as the run's messages: a string is one user text; items are texts and images, texts
 * first. At least one non-empty text or one image. A `data:` image must be an image MIME within
 * the inline-image cap, and all of them together within the admin's per-message total; an
 * http(s) URL is passed on untouched (the server does not fetch it).
 */
function parseRunInput(input: unknown, totalImageBytes: number): AmspRecord[] {
  const empty = () =>
    badRequest(
      "input must be a non-empty string, or an array of text, image_url and audio inline_data items.",
    );
  if (typeof input === "string") {
    if (input.trim() === "") throw empty();
    return [userText(input)];
  }
  if (!Array.isArray(input) || input.length === 0) throw empty();
  const texts: AmspRecord[] = [];
  const images: AmspRecord[] = [];
  const audio: AmspRecord[] = [];
  let imageBytes = 0;
  input.forEach((item: unknown, i) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      throw badRequest(`input[${i}] must be an object.`);
    }
    const part = item as Record<string, unknown>;
    if (part.type === "text") {
      if (typeof part.text !== "string" || part.text.trim() === "") {
        throw badRequest(`input[${i}].text must be a non-empty string.`);
      }
      texts.push(userText(part.text));
      return;
    }
    if (part.type === "image_url") {
      const url = part.image_url;
      if (typeof url === "string" && (url.startsWith("http://") || url.startsWith("https://"))) {
        images.push(imageUrlMessage(url));
        return;
      }
      if (typeof url !== "string" || !url.startsWith("data:image/")) {
        throw badRequest(
          `input[${i}].image_url must be an http(s) URL or a base64 data URL of an image (data:image/<type>;base64,<bytes>).`,
        );
      }
      // Sized before it is pattern-checked: an oversized body is refused without a scan.
      const bytes = dataUrlBytes(url);
      if (bytes > INLINE_IMAGE_MAX_BYTES) {
        throw badRequest(
          `input[${i}].image_url exceeds the ${INLINE_IMAGE_MAX_MB}MB inline image limit.`,
        );
      }
      if (!IMAGE_DATA_URL.test(url)) {
        throw badRequest(
          `input[${i}].image_url must be an http(s) URL or a base64 data URL of an image (data:image/<type>;base64,<bytes>).`,
        );
      }
      imageBytes += bytes;
      images.push(imageUrlMessage(url));
      return;
    }
    if (part.type === "inline_data") {
      // An audio clip (PRFC-0041): WAV or MP3, base64, within the per-clip ceiling. A model that
      // hears no audio still gets it, as a file named on the text — the way an image reaches a
      // model without vision.
      const mime = typeof part.mime_type === "string" ? inputAudioMime(part.mime_type) : null;
      if (mime === null) {
        throw badRequest(`input[${i}].mime_type must be audio/wav or audio/mpeg.`);
      }
      const data = part.data;
      if (typeof data !== "string" || data === "") {
        throw badRequest(`input[${i}].data must be the clip's bytes in base64.`);
      }
      const bytes = dataUrlBytes(`,${data}`);
      if (bytes > INPUT_AUDIO_MAX_BYTES) {
        throw badRequest(`input[${i}].data exceeds the ${INPUT_AUDIO_MAX_MB}MB audio limit.`);
      }
      // A `penguin-file:` reference fails here too: only core's Session writes one.
      const clip = audioBase64(data);
      if (!clip) {
        throw badRequest(`input[${i}].data must be the clip's bytes in base64.`);
      }
      imageBytes += bytes;
      audio.push(inlineData("user", clip, mime));
      return;
    }
    if (part.type === "file") {
      throw badRequest(
        `input[${i}]: the Agent API takes no files; send text, image_url and audio inline_data items.`,
      );
    }
    throw badRequest(`input[${i}].type must be text, image_url or inline_data.`);
  });
  if (imageBytes > totalImageBytes) {
    throw badRequest(
      `input's images and audio exceed the ${Math.floor(totalImageBytes / (1024 * 1024))}MB per-message limit.`,
    );
  }
  return [...texts, ...images, ...audio];
}
