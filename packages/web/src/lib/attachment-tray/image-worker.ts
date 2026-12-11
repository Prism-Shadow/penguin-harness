/**
 * Composer images, off the main thread: decode, thumbnail and normalize (image-process.ts),
 * one message each way, correlated by an id the caller mints.
 *
 * A worker without `OffscreenCanvas` (an older Safari) answers `unsupported` instead of trying,
 * and the caller moves this and every later image to the page (prepare-image.ts).
 */
import { processImage } from "./image-process";

export interface ImageRequest {
  id: number;
  source: Blob;
}

export type ImageResponse =
  | { id: number; ok: true; blob: Blob; thumb: Blob }
  | { id: number; ok: false; unsupported: boolean };

self.onmessage = (event: MessageEvent<ImageRequest>) => {
  const { id, source } = event.data;
  if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") {
    const reply: ImageResponse = { id, ok: false, unsupported: true };
    self.postMessage(reply);
    return;
  }
  processImage(source).then(
    ({ blob, thumb }) => {
      const reply: ImageResponse = { id, ok: true, blob, thumb };
      self.postMessage(reply);
    },
    () => {
      const reply: ImageResponse = { id, ok: false, unsupported: false };
      self.postMessage(reply);
    },
  );
};
