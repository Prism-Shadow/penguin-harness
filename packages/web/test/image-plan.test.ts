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
 *
 * With "Upload original images" on (original quality):
 * Given a phone photo within what every vision API takes, it is sent byte for byte, where the
 *   normalized plan would have shrunk it.
 * Given a photo its EXIF turns, or a HEIC, it is still re-encoded, however small.
 * Given a photo past the byte ceiling, it is first tried at full size and high quality, and only
 *   then smaller, step by step, never below the size the normalized plan sends.
 * Given a picture wider than any vision API takes, its first try is fitted to the pixel ceiling.
 */
import { describe, expect, it } from "vitest";
import {
  IMAGE_MAX_EDGE,
  ORIGINAL_MAX_BYTES,
  ORIGINAL_MAX_EDGE,
  encodeAttempts,
  encodePlan,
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

describe("image plan at original quality", () => {
  const photo = { type: "image/jpeg", size: 3 * MB, width: 4032, height: 3024 };

  it("sends a photo within every vision API's ceilings byte for byte", () => {
    expect(needsReencode(photo, "original")).toBe(false);
    expect(needsReencode(photo)).toBe(true);
  });

  it("still re-encodes a photo its EXIF turns, and a HEIC, however small", () => {
    expect(needsReencode({ ...photo, orientation: 6 }, "original")).toBe(true);
    expect(needsReencode({ ...photo, type: "image/heic", size: 300 * 1024 }, "original")).toBe(
      true,
    );
  });

  it("re-encodes a photo past the byte ceiling at full size first, then smaller, never below normalized", () => {
    const heavy = { ...photo, size: ORIGINAL_MAX_BYTES + 1 };
    expect(needsReencode(heavy, "original")).toBe(true);
    const plan = encodePlan(heavy, "original");
    expect(plan[0]).toMatchObject({ type: "image/jpeg", width: 4032, height: 3024 });
    expect(plan[0]!.quality).toBeGreaterThan(0.85);
    const edges = plan.map((step) => Math.max(step.width, step.height));
    // Sizes only ever go down, and the last ones are what the normalized plan would send.
    expect(edges).toEqual([...edges].sort((a, b) => b - a));
    expect(edges.at(-1)).toBe(IMAGE_MAX_EDGE);
    expect(plan.slice(-encodeAttempts(photo.type).length)).toEqual(encodePlan(heavy, "normalized"));
  });

  it("fits a picture wider than any vision API takes to the pixel ceiling on its first try", () => {
    const panorama = { type: "image/jpeg", size: 2 * MB, width: 12000, height: 3000 };
    expect(needsReencode(panorama, "original")).toBe(true);
    expect(encodePlan(panorama, "original")[0]).toMatchObject({
      width: ORIGINAL_MAX_EDGE,
      height: 2000,
    });
  });
});
