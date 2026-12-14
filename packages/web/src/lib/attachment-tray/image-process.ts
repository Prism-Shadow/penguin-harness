/**
 * The pixel work behind a composer image: one decode, then a thumbnail for the tile and the
 * normalized copy that is sent (image-plan.ts says which and why).
 *
 * It runs on the image worker (image-worker.ts), where `OffscreenCanvas` makes every step
 * off the main thread; prepare-image.ts runs the very same function on the page when no worker
 * can be had, and there the steps are still asynchronous — `createImageBitmap` decodes off
 * thread and `toBlob` encodes off thread — so the page only pays for the draw calls.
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

/** A processed image: the copy to send and the tile's thumbnail. */
export interface ProcessedImage {
  blob: Blob;
  thumb: Blob;
}

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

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
  bitmap: ImageBitmap,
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

/** Decodes `source` once and produces its thumbnail and its normalized copy. Rejects when the browser cannot decode it. */
export async function processImage(source: Blob): Promise<ProcessedImage> {
  const bitmap = await createImageBitmap(source);
  try {
    const { width, height } = bitmap;
    const alpha = mayHaveAlpha(source.type);
    const thumbSize = fitWithin(width, height, THUMB_MAX_WIDTH, THUMB_HEIGHT);
    const thumb = await encode(
      draw(bitmap, thumbSize, !alpha),
      alpha ? { type: "image/png" } : { type: "image/jpeg", quality: 0.8 },
    );
    if (!needsReencode({ type: source.type, size: source.size, width, height })) {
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
    bitmap.close();
  }
}
