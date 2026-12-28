/**
 * - Simultaneous readers share the same encoding; another encoding gets its own bytes.
 * - A burst of cold files cannot crowd out a strict client, a duplicate or a hit. After the queue drains,
 *   the caller can retry a skipped file and receive a valid compressed response.
 */
import { gunzipSync, brotliDecompressSync } from "node:zlib";
import { expect, it } from "vitest";
import { compressedBody } from "../src/static-compression.js";

it("shares an in-flight encoding and keeps gzip separate from brotli", async () => {
  const content = Buffer.from("a short shared asset");
  const first = compressedBody(content, "gzip", "shared", true)!;
  expect(compressedBody(content, "gzip", "shared", false)).toBe(first);
  const other = compressedBody(content, "br", "shared", true)!;
  expect(gunzipSync(await first)).toEqual(content);
  expect(brotliDecompressSync(await other)).toEqual(content);
});

it("limits cold work without rejecting hits and recovers after a burst", async () => {
  const content = Buffer.from("warm");
  const warm = await compressedBody(content, "gzip", "warm", true)!;
  const cold = Array.from({ length: 32 }, (_, i) =>
    compressedBody(Buffer.from(String(i)), "gzip", String(i), true),
  );
  const extra = Buffer.from("extra");
  expect(compressedBody(extra, "gzip", "extra", true)).toBeNull();
  const strict = compressedBody(extra, "br", "extra", false)!;
  expect(compressedBody(Buffer.from("0"), "gzip", "0", true)).toBe(cold[0]);
  expect(await compressedBody(content, "gzip", "warm", true)).toBe(warm);
  await Promise.all(cold);
  expect(brotliDecompressSync(await strict)).toEqual(extra);
  const retried = await compressedBody(extra, "gzip", "extra", true)!;
  expect(gunzipSync(retried)).toEqual(extra);
});
