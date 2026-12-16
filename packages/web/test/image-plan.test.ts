/**
 * What the composer sends for a picked image (image-plan.ts).
 *
 * Given a phone photo (4032x3024, several MB), it is re-encoded down to the long-edge ceiling at
 *   its own ratio.
 * Given a screenshot already small in pixels and bytes, in a format every provider takes, it is
 *   sent byte for byte.
 * Given a format a provider would refuse (HEIC), it is re-encoded even when small.
 * Given a small phone photo whose EXIF turns it, it is re-encoded, so the copy is upright for any
 *   reader; the same photo stored upright is sent byte for byte.
 * Given a small picture, nothing is ever enlarged.
 * Given a source that may be transparent, PNG is tried before a flattened JPEG; a photo goes
 *   straight to JPEG.
 */
import { describe, expect, it } from "vitest";
import {
  IMAGE_MAX_EDGE,
  encodeAttempts,
  fitWithin,
  needsReencode,
} from "../src/lib/attachment-tray";

const MB = 1024 * 1024;

describe("image plan", () => {
  it("re-encodes a phone photo down to the long-edge ceiling at its own ratio", () => {
    const photo = { type: "image/jpeg", size: 5 * MB, width: 4032, height: 3024 };
    expect(needsReencode(photo)).toBe(true);
    expect(fitWithin(photo.width, photo.height, IMAGE_MAX_EDGE, IMAGE_MAX_EDGE)).toEqual({
      width: 2000,
      height: 1500,
    });
  });

  it("sends a small screenshot byte for byte", () => {
    expect(needsReencode({ type: "image/png", size: 400 * 1024, width: 1440, height: 900 })).toBe(
      false,
    );
  });

  it("re-encodes a format a provider would refuse, however small", () => {
    expect(needsReencode({ type: "image/heic", size: 300 * 1024, width: 800, height: 600 })).toBe(
      true,
    );
  });

  it("re-encodes a small photo its EXIF orientation turns, and sends an upright one as is", () => {
    const small = { type: "image/jpeg", size: 300 * 1024, width: 1600, height: 1200 };
    expect(needsReencode({ ...small, orientation: 6 })).toBe(true);
    expect(needsReencode({ ...small, orientation: 1 })).toBe(false);
  });

  it("never enlarges a small picture", () => {
    expect(fitWithin(16, 16, IMAGE_MAX_EDGE, IMAGE_MAX_EDGE)).toEqual({ width: 16, height: 16 });
    expect(fitWithin(3000, 300, 320, 128)).toEqual({ width: 320, height: 32 });
  });

  it("tries PNG first for a source that may be transparent, JPEG straight away for a photo", () => {
    expect(encodeAttempts("image/png")[0]).toEqual({ type: "image/png" });
    expect(encodeAttempts("image/jpeg").every((a) => a.type === "image/jpeg")).toBe(true);
  });
});
