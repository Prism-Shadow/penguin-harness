/**
 * What the composer does to an image before it is sent, as numbers and decisions only — no
 * canvas, no DOM — so the rules can be read and tested apart from the pixels.
 *
 * An image is sent as a **normalized** copy: at most IMAGE_MAX_EDGE on its long edge and, as far
 * as re-encoding can get it, at most IMAGE_TARGET_BYTES. 2000px is the common floor of the vision
 * APIs (Claude allows 8000px per side, but only 2000x2000 once a request carries more than 20
 * images, and every earlier image of a conversation rides each request); 1.5MB keeps each image a
 * small share of a request and of the Trace that records it. An image already inside both bounds,
 * in a format every provider takes, is sent byte for byte — a screenshot is not re-compressed for
 * nothing, and an animated GIF keeps its frames — unless it is a JPEG whose EXIF turns it (a phone
 * photo): the decoder draws it upright, and the re-encoded copy keeps it so for every reader.
 *
 * With the account's "Upload original images" on, an image is sent at **original** quality
 * instead: the same rules against the strictest single-image ceilings of the vision APIs rather
 * than the normalized bounds (ORIGINAL_MAX_EDGE, ORIGINAL_MAX_BYTES). The server never re-encodes
 * an image and passes it to the provider as it is, so these ceilings are the only send limit an
 * original meets: past them it is re-encoded at full size first and scaled down only as far as its
 * bytes require. What the ceilings do not cover is the request as a whole: Claude's 2000x2000 rule
 * past 20 images in one request, and a provider's cap on a request's total size.
 */

/** Long-edge ceiling of a sent image, in pixels. */
export const IMAGE_MAX_EDGE = 2000;

/** Byte size a re-encoded image aims for (and an untouched one must be within). */
export const IMAGE_TARGET_BYTES = 1.5 * 1024 * 1024;

/**
 * Long-edge ceiling of an image sent at original quality: the largest side the strictest vision
 * API takes (Claude refuses an image past 8000px on a side).
 */
export const ORIGINAL_MAX_EDGE = 8000;

/**
 * Byte ceiling of an image sent at original quality. Claude refuses an image whose base64 passes
 * 5MB, which is 3.75MB of bytes (Bedrock states the 3.75MB itself); the other vision APIs take
 * more, and a model without vision opens the copy with read_file, whose ceiling is 5MB.
 */
export const ORIGINAL_MAX_BYTES = 3.75 * 1024 * 1024;

/** How a picked image is sent: normalized (the default) or at original quality. */
export type ImageQuality = "normalized" | "original";

/** The two ceilings a sent image keeps within. */
export interface ImageBounds {
  maxEdge: number;
  maxBytes: number;
}

const BOUNDS: Record<ImageQuality, ImageBounds> = {
  normalized: { maxEdge: IMAGE_MAX_EDGE, maxBytes: IMAGE_TARGET_BYTES },
  original: { maxEdge: ORIGINAL_MAX_EDGE, maxBytes: ORIGINAL_MAX_BYTES },
};

/** The ceilings an image sent at `quality` keeps within. */
export function imageBounds(quality: ImageQuality): ImageBounds {
  return BOUNDS[quality];
}

/**
 * Largest picked image the composer will open, in MB. What is uploaded is the prepared copy, a
 * few MB at most at either quality, so this bounds the decode, not a transfer: past it a picture
 * is tens of megapixels and its decoded bitmap alone runs to hundreds of megabytes.
 */
export const IMAGE_SOURCE_MAX_MB = 50;

/** The composer tile's thumbnail box: twice the tile's 56px height, for a 2x screen, plus slack. */
export const THUMB_HEIGHT = 128;
export const THUMB_MAX_WIDTH = 320;

/** Formats every vision provider accepts as they are. */
const PASSTHROUGH_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/** Formats that may carry transparency, which a JPEG cannot keep. */
const ALPHA_TYPES = new Set(["image/png", "image/gif", "image/webp", "image/avif"]);

/** Facts about a decoded source image. */
export interface SourceImage {
  /** Its media type as the browser reported it (may be empty for an unnamed paste). */
  type: string;
  /** Its size in bytes. */
  size: number;
  width: number;
  height: number;
  /** EXIF Orientation (1–8, image-header.ts); absent or 1 means stored as shown. */
  orientation?: number;
}

/** One way to encode the normalized copy. */
export interface EncodeAttempt {
  type: "image/png" | "image/jpeg";
  /** JPEG quality, 0..1; absent for PNG. */
  quality?: number;
}

/**
 * The size `width`x`height` takes inside a `maxWidth`x`maxHeight` box at its own ratio — never
 * enlarged, never below one pixel on a side.
 */
export function fitWithin(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number,
): { width: number; height: number } {
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Whether a source has to be re-encoded to be sent at `quality`: an unsupported format, too many
 * pixels, too many bytes, or an EXIF orientation that turns it. At original quality only the
 * ceilings are wider: a HEIC photo is still converted, and a turned JPEG still drawn upright.
 */
export function needsReencode(source: SourceImage, quality: ImageQuality = "normalized"): boolean {
  const bounds = imageBounds(quality);
  return (
    !PASSTHROUGH_TYPES.has(source.type.toLowerCase()) ||
    Math.max(source.width, source.height) > bounds.maxEdge ||
    source.size > bounds.maxBytes ||
    (source.orientation ?? 1) !== 1
  );
}

/** Whether a source's format can carry transparency (then PNG is tried before a flattened JPEG). */
export function mayHaveAlpha(type: string): boolean {
  return ALPHA_TYPES.has(type.toLowerCase());
}

/**
 * The encodings to try, in order, until one lands within IMAGE_TARGET_BYTES; the last one is used
 * whatever its size. A source that may be transparent tries PNG first, so a logo or a UI capture
 * keeps its alpha and its crisp edges when it fits; a JPEG is flattened onto white.
 */
export function encodeAttempts(type: string): EncodeAttempt[] {
  const jpeg: EncodeAttempt[] = [0.85, 0.72, 0.6, 0.5].map((quality) => ({
    type: "image/jpeg",
    quality,
  }));
  return mayHaveAlpha(type) ? [{ type: "image/png" }, ...jpeg] : jpeg;
}

/** One encode to try: the size the picture is drawn at, and how it is encoded. */
export interface EncodeStep extends EncodeAttempt {
  width: number;
  height: number;
}

/** JPEG qualities an original is tried at, at its full size. */
const ORIGINAL_QUALITIES = [0.92, 0.85];

/** How much of the long edge each step down keeps, when an original's bytes do not fit at full size. */
const ORIGINAL_STEP_DOWN = 0.75;

/**
 * Every encode to try for a source that needs re-encoding, in order, until one lands within its
 * quality's byte ceiling (the smallest is kept when none does).
 *
 * Normalized: the picture fitted into IMAGE_MAX_EDGE, then {@link encodeAttempts} at that size.
 * Original: first the full size (within ORIGINAL_MAX_EDGE) — PNG when the source may be
 * transparent, then JPEG at high quality — then smaller, a quarter off the long edge a step, and
 * last the normalized size and its attempts. So an original is scaled down only as far as its
 * bytes require, never below what it would have been sent at with the setting off; and a size a
 * browser cannot draw (a phone caps a canvas's pixels) is passed over for the next.
 */
export function encodePlan(
  source: { type: string; width: number; height: number },
  quality: ImageQuality,
): EncodeStep[] {
  const normal = fitWithin(source.width, source.height, IMAGE_MAX_EDGE, IMAGE_MAX_EDGE);
  const normalized = encodeAttempts(source.type).map((attempt) => ({ ...attempt, ...normal }));
  if (quality === "normalized") return normalized;
  const full = fitWithin(source.width, source.height, ORIGINAL_MAX_EDGE, ORIGINAL_MAX_EDGE);
  const steps: EncodeStep[] = [];
  if (mayHaveAlpha(source.type)) steps.push({ type: "image/png", ...full });
  for (const q of ORIGINAL_QUALITIES) steps.push({ type: "image/jpeg", quality: q, ...full });
  const fullEdge = Math.max(full.width, full.height);
  for (
    let edge = fullEdge * ORIGINAL_STEP_DOWN;
    edge > IMAGE_MAX_EDGE;
    edge *= ORIGINAL_STEP_DOWN
  ) {
    const size = fitWithin(full.width, full.height, edge, edge);
    steps.push({ type: "image/jpeg", quality: ORIGINAL_QUALITIES.at(-1)!, ...size });
  }
  const planned = (step: EncodeStep) =>
    steps.some(
      (s) =>
        s.type === step.type &&
        s.quality === step.quality &&
        s.width === step.width &&
        s.height === step.height,
    );
  return [...steps, ...normalized.filter((step) => !planned(step))];
}
