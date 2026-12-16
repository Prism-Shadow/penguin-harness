/**
 * The pixel work behind a composer image: one decode, then a thumbnail for the tile and the
 * normalized copy that is sent (image-plan.ts says which and why).
 *
 * It runs on the image worker (image-worker.ts), where `OffscreenCanvas` makes every step
 * off the main thread; prepare-image.ts runs the very same function on the page when no worker
 * can be had, and there the steps are still asynchronous — `createImageBitmap` decodes off
 * thread and `toBlob` encodes off thread — so the page only pays for the draw calls.
 *
 * Decoding falls back step by step, because a phone's browser is where each step goes missing:
 * `createImageBitmap` asked to honour the EXIF orientation, then without the option (an engine
 * that does not know it), then — on the page only — an `<img>` element, which decodes what the
 * browser can show at all (Safari shows HEIC). A source none of them reads is an
 * UnreadableImage, which says whether it was a HEIF photo, so the tile can say why.
 */
import {
  IMAGE_MAX_EDGE,
  IMAGE_TARGET_BYTES,
  THUMB_HEIGHT,
  THUMB_MAX_WIDTH,
  encodeAttempts,
  fitWithin,
  mayHaveAlpha,
  needsReencode,
} from "./image-plan";
import type { EncodeAttempt } from "./image-plan";
import { HEADER_BYTES, isHeifBytes, isHeifName, jpegOrientation } from "./image-header";

/** A processed image: the copy to send and the tile's thumbnail. */
export interface ProcessedImage {
  blob: Blob;
  thumb: Blob;
}

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

/** A source no decoder here could read; `heif` when it is a HEIF (HEIC) photo, which most browsers cannot decode. */
export class UnreadableImage extends Error {
  constructor(readonly heif: boolean) {
    super(heif ? "HEIF image this browser cannot decode" : "unreadable image");
    this.name = "UnreadableImage";
  }
}

/** A decoded picture, drawn upright, and how to let go of it. */
interface Decoded {
  image: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
}

async function viaBitmap(source: Blob, options?: ImageBitmapOptions): Promise<Decoded> {
  const bitmap = await createImageBitmap(source, options);
  return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
}

/** Decodes with an `<img>` element: the page only (a worker has no DOM). */
async function viaElement(source: Blob): Promise<Decoded> {
  const url = URL.createObjectURL(source);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (img.naturalWidth === 0 || img.naturalHeight === 0) throw new Error("empty image");
    return {
      image: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/** Decodes `source` upright by the first means that reads it; rejects when none does. */
async function decode(source: Blob): Promise<Decoded> {
  if (typeof createImageBitmap !== "undefined") {
    try {
      return await viaBitmap(source, { imageOrientation: "from-image" });
    } catch {
      // An engine that rejects the option, or a decode that failed: once more without it.
    }
    try {
      return await viaBitmap(source);
    } catch {
      // Fall through to the element, where there is one.
    }
  }
  if (typeof document !== "undefined" && typeof Image !== "undefined") return viaElement(source);
  throw new Error("no decoder");
}

/** The leading bytes of `source`, for its EXIF orientation and its container; empty when unreadable. */
async function header(source: Blob): Promise<Uint8Array> {
  try {
    return new Uint8Array(await source.slice(0, HEADER_BYTES).arrayBuffer());
  } catch {
    return new Uint8Array();
  }
}

function canvasOf(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function encode(canvas: AnyCanvas, attempt: EncodeAttempt): Promise<Blob> {
  if ("convertToBlob" in canvas) {
    return canvas.convertToBlob({
      type: attempt.type,
      ...(attempt.quality !== undefined ? { quality: attempt.quality } : {}),
    });
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("encode failed"))),
      attempt.type,
      attempt.quality,
    ),
  );
}

/** Draws `bitmap` scaled into a fresh canvas; `flatten` paints white underneath, for a JPEG. */
function draw(
  bitmap: CanvasImageSource,
  size: { width: number; height: number },
  flatten: boolean,
): AnyCanvas {
  const canvas = canvasOf(size.width, size.height);
  const ctx = canvas.getContext("2d") as
    OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (ctx === null) throw new Error("no 2d context");
  if (flatten) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size.width, size.height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, size.width, size.height);
  return canvas;
}

/**
 * Decodes `source` once and produces its thumbnail and its normalized copy. Rejects with an
 * UnreadableImage when nothing here can decode it.
 */
export async function processImage(source: Blob): Promise<ProcessedImage> {
  const head = await header(source);
  let decoded: Decoded;
  try {
    decoded = await decode(source);
  } catch {
    const name = source instanceof File ? source.name : "";
    throw new UnreadableImage(isHeifBytes(head) || isHeifName(source.type, name));
  }
  const bitmap = decoded.image;
  try {
    const { width, height } = decoded;
    const alpha = mayHaveAlpha(source.type);
    const thumbSize = fitWithin(width, height, THUMB_MAX_WIDTH, THUMB_HEIGHT);
    const thumb = await encode(
      draw(bitmap, thumbSize, !alpha),
      alpha ? { type: "image/png" } : { type: "image/jpeg", quality: 0.8 },
    );
    const orientation = jpegOrientation(head);
    if (!needsReencode({ type: source.type, size: source.size, width, height, orientation })) {
      return { blob: source, thumb };
    }
    const size = fitWithin(width, height, IMAGE_MAX_EDGE, IMAGE_MAX_EDGE);
    let best: Blob | null = null;
    let flat: AnyCanvas | null = null;
    let clear: AnyCanvas | null = null;
    for (const attempt of encodeAttempts(source.type)) {
      const canvas =
        attempt.type === "image/png"
          ? (clear ??= draw(bitmap, size, false))
          : (flat ??= draw(bitmap, size, true));
      const blob = await encode(canvas, attempt);
      if (best === null || blob.size < best.size) best = blob;
      if (blob.size <= IMAGE_TARGET_BYTES) {
        best = blob;
        break;
      }
    }
    return { blob: best!, thumb };
  } finally {
    decoded.close();
  }
}
