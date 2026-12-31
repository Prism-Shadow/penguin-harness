/**
 * What the composer uploads for a picked image (lib/attachment-tray image-process.ts), normalized
 * and with "Upload original images" on, against the browser's bitmap and canvas (faked in
 * test/helpers/browser-image.ts: a photo encodes to 0.3 bytes a pixel at full JPEG quality).
 *
 * Given a 12 MP phone photo of 3 MB, stored upright, when it is prepared at original quality,
 *   then the picked file itself is sent; normalized, a 2000 px copy is.
 * Given the same photo at 9 MB, at original quality, then it is re-encoded at its full size,
 *   within the byte ceiling.
 * Given a photo too heavy for the byte ceiling even at full size, at original quality, then it is
 *   scaled down only as far as its bytes require — still larger than the normalized copy.
 * Given a 48 MP photo a phone's canvas cannot encode at full size, at original quality, then a
 *   smaller copy that it can is sent rather than the image failing.
 */
import { describe, expect, it } from "vitest";
import { IMAGE_MAX_EDGE, ORIGINAL_MAX_BYTES } from "../src/lib/attachment-tray";
import { processImage } from "../src/lib/attachment-tray/image-process";
import { fakeImageCodec } from "./helpers/browser-image";

const MB = 1024 * 1024;

/** A picked JPEG of `size` bytes, stored upright: only its header is ever read. */
function picked(name: string, size: number): File {
  const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02])], name, {
    type: "image/jpeg",
  });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

describe("image processing at original quality", () => {
  it("sends a photo within the ceilings as picked, where the normalized copy is 2000 px", async () => {
    const photo = picked("IMG_0001.jpg", 3 * MB);
    const codec = fakeImageCodec({ pictures: new Map([[photo, { width: 4032, height: 3024 }]]) });

    expect((await processImage(photo, "original")).blob).toBe(photo);
    const normalized = (await processImage(photo)).blob;
    expect(codec.encodedAs(normalized)).toMatchObject({ width: 2000, height: 1500 });
  });

  it("re-encodes a photo past the byte ceiling at its full size", async () => {
    const photo = picked("IMG_0002.jpg", 9 * MB);
    const codec = fakeImageCodec({ pictures: new Map([[photo, { width: 4032, height: 3024 }]]) });

    const sent = (await processImage(photo, "original")).blob;
    expect(codec.encodedAs(sent)).toMatchObject({ type: "image/jpeg", width: 4032, height: 3024 });
    expect(sent.size).toBeLessThanOrEqual(ORIGINAL_MAX_BYTES);
  });

  it("scales a photo too heavy at full size down only as far as its bytes require", async () => {
    const photo = picked("noisy.jpg", 12 * MB);
    const codec = fakeImageCodec({
      pictures: new Map([[photo, { width: 4032, height: 3024 }]]),
      // Twice a photo's weight: no full-size encode fits the ceiling.
      bytes: (e) => Math.round(e.width * e.height * 0.6 * (e.quality ?? 1)),
    });

    const sent = (await processImage(photo, "original")).blob;
    const drawn = codec.encodedAs(sent)!;
    expect(sent.size).toBeLessThanOrEqual(ORIGINAL_MAX_BYTES);
    expect(drawn.width).toBeLessThan(4032);
    expect(drawn.width).toBeGreaterThan(IMAGE_MAX_EDGE);
    expect(drawn.width / drawn.height).toBeCloseTo(4032 / 3024, 2);
  });

  it("sends a smaller copy of a photo whose full size a phone's canvas cannot encode", async () => {
    const photo = picked("IMG_48MP.jpg", 20 * MB);
    const codec = fakeImageCodec({
      pictures: new Map([[photo, { width: 8064, height: 6048 }]]),
      maxCanvasPixels: 4096 * 4096,
    });

    const sent = (await processImage(photo, "original")).blob;
    const drawn = codec.encodedAs(sent)!;
    expect(drawn.width * drawn.height).toBeLessThanOrEqual(4096 * 4096);
    expect(drawn.width).toBeGreaterThan(IMAGE_MAX_EDGE);
    expect(sent.size).toBeLessThanOrEqual(ORIGINAL_MAX_BYTES);
  });
});
