/**
 * Reference images for image and video generation (`t2i`, `t2v`): the images a generated image or
 * video is based on.
 *
 * They go in the same user message as the prompt, after it, a file as `inline_data.done` and a URL
 * as `image_url.done`; MMSP carries them to each provider's own field (OpenAI's `/images/edits`,
 * OpenRouter's `input_references`, TokenDance's `image`, the message's images on a Gemini content
 * model, the newest message's images on Gemini Omni) and counts their Tokens as `prompt_tokens.image`.
 *
 * A file is checked by its bytes, whatever type it was sent as: PNG, JPEG, GIF or WebP, not empty,
 * at most MAX_ATTACHMENT_BYTES. A URL is an http(s) address without credentials, passed on as it
 * is: whoever reads it (the provider, or MMSP for a client that sends bytes) judges its type.
 * Whether the bound model takes them at all is its row's `vision` mark (tools.ts).
 */
import type { ContentItem } from "@prismshadow/mmsp";
import { badInput, ToolError } from "./errors.js";
import type { ModelRef } from "./host.js";
import { MAX_ATTACHMENT_BYTES, type Attachment } from "./operations.js";

/**
 * The most reference images one generation takes. GPT Image takes 16, Nano Banana and Seedream
 * 14 each: 8 covers what people ask for and stays clear of those limits; a provider whose own
 * limit is lower refuses the request, and the run reports it.
 */
export const MAX_REFERENCE_IMAGES = 8;

/** The longest reference URL taken. */
const MAX_URL_CHARS = 4096;

/** One reference image: a file's bytes, or the http(s) URL of one. */
export type Reference = Attachment | { url: string };

const startsWith = (data: Uint8Array, bytes: number[], at = 0) =>
  data.byteLength >= at + bytes.length && bytes.every((b, i) => data[at + i] === b);
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** The image type the bytes are, by their signature: PNG, JPEG, GIF or WebP; undefined otherwise. */
export function imageTypeOf(data: Uint8Array): string | undefined {
  if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(data, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(data, ascii("GIF87a")) || startsWith(data, ascii("GIF89a"))) return "image/gif";
  if (startsWith(data, ascii("RIFF")) && startsWith(data, ascii("WEBP"), 8)) return "image/webp";
  return undefined;
}

function referenceUrl(raw: string, which: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw badInput(`${which} is not a URL: give an http:// or https:// address.`);
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw badInput(`${which} must be an http:// or https:// address without credentials.`);
  }
  if (url.href.length > MAX_URL_CHARS) {
    throw badInput(`${which} is longer than ${MAX_URL_CHARS.toLocaleString("en")} characters.`);
  }
  return url.href;
}

/**
 * The content items of the reference images, in order; none for none. A 400 naming the image at
 * fault when there are too many, or one is not an image this operation takes.
 */
export function referenceItems(references: readonly Reference[] | undefined): ContentItem[] {
  if (references === undefined || references.length === 0) return [];
  if (references.length > MAX_REFERENCE_IMAGES) {
    throw badInput(
      `Send at most ${MAX_REFERENCE_IMAGES} reference images; ${references.length} were given.`,
    );
  }
  return references.map((ref, index): ContentItem => {
    const which = references.length === 1 ? "The reference image" : `Reference image ${index + 1}`;
    if ("url" in ref) return { type: "image_url.done", image_url: referenceUrl(ref.url, which) };
    if (ref.data.byteLength === 0) throw badInput(`${which} is empty.`);
    if (ref.data.byteLength > MAX_ATTACHMENT_BYTES) {
      throw badInput(`${which} is larger than ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MiB.`);
    }
    const mimeType = imageTypeOf(ref.data);
    if (mimeType === undefined) throw badInput(`${which} is not a PNG, JPEG, GIF or WebP image.`);
    return { type: "inline_data.done", mime_type: mimeType, data: Buffer.from(ref.data) };
  });
}

/**
 * Refuses reference images before anything is sent when the model's row says it takes no image
 * input (`vision = false`), the rule a chat follows to decide whether its model sees images; a row
 * with no mark takes them, and the provider decides.
 */
export function requireReferenceInput(
  model: ModelRef,
  vision: boolean | undefined,
  op: "t2i" | "t2v" = "t2i",
): void {
  if (vision !== false) return;
  const kind = op === "t2v" ? "video" : "image";
  const article = op === "t2v" ? "a" : "an";
  throw new ToolError(
    409,
    "references_unsupported",
    `The ${kind} model ${model.provider} / ${model.modelId} does not take reference images: its model settings mark it without image input. Generate without reference images, or ask the person to turn image input on for this model in the model settings (if the model does take images) or to bind ${article} ${kind} model that does.`,
  );
}
