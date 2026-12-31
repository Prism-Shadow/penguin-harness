/**
 * The browser's image boundary, faked for jsdom, which decodes no image and draws no canvas: an
 * `Image` that decodes or fails as the test says — through `decode()`, and through the `onload` /
 * `onerror` its `src` assignment fires — blob URLs that are made for a picked file and let go,
 * and, when the test names an encoding, a canvas that draws nothing and encodes to it. Its
 * bitmap side — `createImageBitmap` and `OffscreenCanvas`, which the composer's image work uses —
 * is {@link fakeImageCodec}.
 *
 * Call it in a test or a `beforeEach`; the config's `unstubGlobals` puts `Image` and `URL` back
 * after each test, and the caller's `vi.restoreAllMocks()` the canvas.
 */
import { vi } from "vitest";

export interface BrowserImageOptions {
  /** Whether a picked file decodes as an image. */
  decodes?: boolean;
  /** The decoded image's natural size. */
  width?: number;
  height?: number;
  /** What the canvas encodes a drawn image as; omitted, the canvas is left alone. */
  encoded?: string;
  /** The blob URL a picked file is given. */
  blobUrl?: string;
}

export interface BrowserImageFake {
  /** The blob URLs let go, in order. */
  readonly revoked: readonly string[];
}

export function fakeBrowserImage(options: BrowserImageOptions = {}): BrowserImageFake {
  const { decodes = true, width = 640, height = 480, encoded, blobUrl = "blob:picked" } = options;
  const revoked: string[] = [];

  class FakeImage {
    naturalWidth = decodes ? width : 0;
    naturalHeight = decodes ? height : 0;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    private current = "";
    get src(): string {
      return this.current;
    }
    set src(value: string) {
      this.current = value;
      queueMicrotask(() => (decodes ? this.onload?.() : this.onerror?.()));
    }
    decode(): Promise<void> {
      return decodes ? Promise.resolve() : Promise.reject(new Error("Broken image"));
    }
  }
  vi.stubGlobal("Image", FakeImage);

  // A URL still parses: only the blob-URL statics are the fake's.
  class FakeURL extends URL {
    static override createObjectURL(): string {
      return blobUrl;
    }
    static override revokeObjectURL(url: string): void {
      revoked.push(url);
    }
  }
  vi.stubGlobal("URL", FakeURL);

  if (encoded !== undefined) {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(encoded);
  }

  return { revoked };
}

/** One encode the fake canvas made: the size drawn and how it was encoded. */
export interface FakeEncode {
  type: string;
  quality?: number;
  width: number;
  height: number;
}

export interface ImageCodecOptions {
  /** What each picked blob decodes to, by identity; a blob not listed does not decode. */
  pictures: ReadonlyMap<Blob, { width: number; height: number }>;
  /**
   * The bytes an encode yields. By default a photo's: 0.3 bytes a pixel at full JPEG quality,
   * scaling with the quality (PNG counts as full).
   */
  bytes?: (encode: FakeEncode) => number;
  /** The most pixels a canvas encodes; past it the encode fails, as a phone's canvas does. */
  maxCanvasPixels?: number;
}

export interface ImageCodecFake {
  /** What an encoded blob is, or undefined for a blob the fake did not make. */
  encodedAs(blob: Blob): FakeEncode | undefined;
}

/**
 * The bitmap side of the browser's image boundary, for the composer's image work
 * (lib/attachment-tray image-process.ts): `createImageBitmap` decodes the pictures the test
 * names, and an `OffscreenCanvas` draws nothing and encodes to a blob of the size `bytes` says.
 * Off a page there is neither, so both are stubbed; the config's `unstubGlobals` removes them.
 */
export function fakeImageCodec(options: ImageCodecOptions): ImageCodecFake {
  const bytes =
    options.bytes ?? ((e: FakeEncode) => Math.round(e.width * e.height * 0.3 * (e.quality ?? 1)));
  const made = new WeakMap<Blob, FakeEncode>();

  vi.stubGlobal("createImageBitmap", async (source: Blob) => {
    const picture = options.pictures.get(source);
    if (picture === undefined) {
      throw new DOMException("The source image could not be decoded.", "InvalidStateError");
    }
    return { width: picture.width, height: picture.height, close() {} };
  });

  class FakeOffscreenCanvas {
    constructor(
      readonly width: number,
      readonly height: number,
    ) {}
    getContext() {
      return {
        fillStyle: "",
        imageSmoothingEnabled: false,
        imageSmoothingQuality: "low",
        fillRect() {},
        drawImage() {},
      };
    }
    async convertToBlob(request: { type?: string; quality?: number } = {}): Promise<Blob> {
      const encode: FakeEncode = {
        type: request.type ?? "image/png",
        ...(request.quality !== undefined ? { quality: request.quality } : {}),
        width: this.width,
        height: this.height,
      };
      const cap = options.maxCanvasPixels;
      if (cap !== undefined && this.width * this.height > cap) {
        throw new DOMException("The canvas is too large to encode.", "EncodingError");
      }
      const blob = new Blob([new Uint8Array(bytes(encode))], { type: encode.type });
      made.set(blob, encode);
      return blob;
    }
  }
  vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);

  return { encodedAs: (blob) => made.get(blob) };
}
