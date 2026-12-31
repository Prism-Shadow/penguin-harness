/**
 * Turns a picked image into what the composer needs: an object URL for the tile's thumbnail, an
 * object URL for the lightbox, and the copy to upload — normalized, or at original quality
 * (image-plan.ts).
 *
 * The work runs on a worker created on first use and kept for the page's life (image-worker.ts).
 * Where a worker cannot be had — none in the runtime, a construction that throws, a worker with
 * no `OffscreenCanvas` — the same function runs here instead, still asynchronous end to end; an
 * image the worker could not decode is tried once more here. At most two images are processed at
 * once, whichever side does it.
 */
import { processImage } from "./image-process";
import { Limiter } from "./limiter";
import type { ImageQuality } from "./image-plan";
import type { ImageRequest, ImageResponse } from "./image-worker";

export interface PreparedImage {
  /** The copy to send: what is uploaded. */
  blob: Blob;
  /** The tile's picture. */
  thumbUrl: string;
  /** The lightbox's picture (the copy to send). */
  fullUrl: string;
}

const limiter = new Limiter(2);

/** undefined: not tried yet. null: unavailable here, process on this thread. */
let worker: Worker | null | undefined;
let nextId = 0;
const pending = new Map<number, (response: ImageResponse) => void>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    const created = new Worker(new URL("./image-worker.ts", import.meta.url), { type: "module" });
    created.onmessage = (event: MessageEvent<ImageResponse>) => {
      const resolve = pending.get(event.data.id);
      if (resolve) {
        pending.delete(event.data.id);
        resolve(event.data);
      }
    };
    // A worker that dies takes its requests with it: answer them as unsupported, which sends
    // them (and everything after) to this thread instead of leaving them open forever.
    created.onerror = () => {
      worker = null;
      for (const [id, resolve] of pending) resolve({ id, ok: false, unsupported: true });
      pending.clear();
    };
    worker = created;
  } catch {
    worker = null;
  }
  return worker;
}

async function processAnywhere(
  source: Blob,
  quality: ImageQuality,
): Promise<{ blob: Blob; thumb: Blob }> {
  const w = getWorker();
  if (w !== null) {
    const id = nextId++;
    const response = await new Promise<ImageResponse>((resolve) => {
      pending.set(id, resolve);
      const request: ImageRequest = { id, source, quality };
      w.postMessage(request);
    });
    if (response.ok) return { blob: response.blob, thumb: response.thumb };
    // The worker could not decode this one: the page tries it once more, with the `<img>`
    // element a worker lacks (it reads what the browser can show — Safari's HEIC among it).
    if (!response.unsupported) return processImage(source, quality);
    worker = null;
  }
  return processImage(source, quality);
}

/**
 * Prepares one image to be sent at `quality`; rejects (image-process.ts UnreadableImage) when the
 * browser cannot decode it.
 */
export function prepareImage(
  source: Blob,
  quality: ImageQuality = "normalized",
): Promise<PreparedImage> {
  return limiter.run(async () => {
    const { blob, thumb } = await processAnywhere(source, quality);
    return {
      blob,
      thumbUrl: URL.createObjectURL(thumb),
      fullUrl: URL.createObjectURL(blob),
    };
  });
}
