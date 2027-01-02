/**
 * Vision probe classification: the three-valued verdict that decides whether the models
 * dialog turns "supports vision" on, off, or leaves it alone.
 *
 * The distinction under test is the whole point of the feature: a model that ANSWERS "I
 * cannot take images" has told us something definitive (switch it off), while a probe that
 * failed on auth or the network has told us nothing (leave the user's setting untouched).
 * Getting that backwards would silently disable vision on a working model.
 */
import { describe, expect, it } from "vitest";
import { crc32, inflateSync } from "node:zlib";
import type { LLMOutcome } from "@prismshadow/penguin-core";
import {
  VISION_PROBE_IMAGE,
  classifyVisionProbe,
  classifyVisionProbeError,
  isImageRejection,
} from "../src/vision-detect.js";

const failed = (errorMessage: string): LLMOutcome => ({ status: "fatal", errorMessage });

describe("VISION_PROBE_IMAGE", () => {
  const bytes = Buffer.from(VISION_PROBE_IMAGE.slice("data:image/png;base64,".length), "base64");

  it("is a tiny inline PNG data URL, so the probe sends the least it can", () => {
    expect(VISION_PROBE_IMAGE.startsWith("data:image/png;base64,")).toBe(true);
    expect([...bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(bytes.length).toBeLessThan(200);
  });

  it("decodes: every chunk's CRC holds and the IDAT inflates to the pixel bytes the IHDR declares", () => {
    // A strict decoder (LiteLLM and the gateways built on it) answers a short image with a 400
    // "unsupported image", which isImageRejection reads as the model refusing images.
    const channels: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
    expect(bytes.readUInt32BE(16)).toBe(1);
    expect(bytes.readUInt32BE(20)).toBe(1);
    const colorType = bytes[25]!;
    expect(channels[colorType]).toBeDefined();
    let inflated = Buffer.alloc(0);
    for (let offset = 8; offset < bytes.length;) {
      const length = bytes.readUInt32BE(offset);
      const type = bytes.toString("ascii", offset + 4, offset + 8);
      const data = bytes.subarray(offset + 8, offset + 8 + length);
      expect(crc32(Buffer.concat([Buffer.from(type, "ascii"), data]))).toBe(
        bytes.readUInt32BE(offset + 8 + length),
      );
      if (type === "IDAT") inflated = Buffer.concat([inflated, inflateSync(data)]);
      offset += 12 + length;
    }
    expect(inflated.length).toBe(1 + channels[colorType]!);
  });
});

describe("classifyVisionProbe", () => {
  it("treats a completed answer as vision support", () => {
    expect(classifyVisionProbe({ status: "completed" }, false)).toBe("supported");
  });

  it("treats streamed content as support even if the run then trips its tiny cap", () => {
    // Same allowance the connectivity probe makes: the image was plainly accepted, which
    // is the only question being asked.
    expect(classifyVisionProbe(failed("max tokens reached"), true)).toBe("supported");
  });

  it("reads an image-specific rejection as a definitive no", () => {
    for (const msg of [
      "Invalid content type 'image_url' for this model",
      "This model does not support image input",
      "400 Bad Request: unsupported image content",
      "The selected model has no vision capability",
      "modality not supported: image",
      "This model does not support vision.",
      "This model doesn't support multimodal input",
      "Vision is not supported by this endpoint",
      "Qwen/Qwen3-8B is not a multimodal model",
      "Qwen/Qwen3-8B is not a vision-language model",
      "This model is not multimodal",
      "This model does not have vision capabilities",
      "This model doesn’t support the vision modality",
      "This model cannot process vision input",
      "Input modality 'image' is not supported",
      "Vision capabilities are not enabled for this model",
      "Vision is currently not supported",
      "acme-vision-lite does not support image input",
    ]) {
      expect(classifyVisionProbe(failed(msg), false)).toBe("unsupported");
    }
  });

  it("does NOT read an unrelated failure as a no — the setting must survive it", () => {
    for (const msg of [
      "401 Unauthorized: invalid api key",
      "fetch failed: ECONNREFUSED",
      "request timed out",
      "429 rate limit exceeded",
      "Invalid request: missing parameter 'model'",
      "500 Internal Server Error",
    ]) {
      expect(classifyVisionProbe(failed(msg), false)).toBe("failed");
    }
  });

  it("does NOT take the model's own name, or a host's, for a refusal", () => {
    for (const msg of [
      "401 Incorrect API key provided for acme-vision-lite",
      "404 The model acme/vision-pro does not exist or you do not have access to it",
      "400 The model `llama-3.2-90b-vision-preview` has been decommissioned and is no longer supported.",
      "404 The model acme-multimodal is not supported",
      "404 There is no vision-pro model",
      "429 Rate limit reached for acme-11b-vision-instruct",
      "429 Provisioned throughput exceeded, please retry later",
      "getaddrinfo ENOTFOUND vision.example.com",
    ]) {
      expect(classifyVisionProbe(failed(msg), false), msg).toBe("failed");
      expect(classifyVisionProbeError(new Error(msg)), msg).toBe("failed");
    }
  });

  it("reads a refused key as a failed check whatever its message says, and other refusals by theirs", () => {
    const refused = (errorCode: "auth" | "denied", errorMessage: string): LLMOutcome => ({
      status: "fatal",
      errorCode,
      errorMessage,
    });
    expect(classifyVisionProbe(refused("auth", "This key has no vision access"), false)).toBe(
      "failed",
    );
    // A gateway may answer an image a model cannot take with 403 or 404, which are "denied" too.
    expect(
      classifyVisionProbe(refused("denied", "This model does not support image input"), false),
    ).toBe("unsupported");
  });
});

describe("classifyVisionProbeError (the SDK can throw before streaming)", () => {
  it("keeps the same split for thrown errors", () => {
    expect(classifyVisionProbeError(new Error("image_url is not supported"))).toBe("unsupported");
    expect(classifyVisionProbeError(new Error("OPENAI_API_KEY is not set"))).toBe("failed");
    expect(classifyVisionProbeError("some string failure")).toBe("failed");
  });
});

describe("isImageRejection", () => {
  it("matches case-insensitively", () => {
    expect(isImageRejection("UNSUPPORTED IMAGE")).toBe(true);
    expect(isImageRejection("VISION IS NOT SUPPORTED")).toBe(true);
  });

  it("never fires on a bare validation error with no image concept in it", () => {
    // The asymmetry that matters: a false positive switches vision off on a working model.
    expect(isImageRejection("invalid request")).toBe(false);
    expect(isImageRejection("bad request")).toBe(false);
    expect(isImageRejection("unauthorized")).toBe(false);
  });
});
