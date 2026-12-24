// Cancellation during handoff must skip the write and release the next writer.
import { expect, it } from "vitest";
import { withFileLock } from "../src/internal/file-lock.js";

it("skips a caller aborted during lock handoff and lets the next writer proceed", async () => {
  const controller = new AbortController();
  const writes: string[] = [];
  const first = withFileLock(
    "k",
    async () => {
      writes.push("cancelled");
    },
    controller.signal,
  );
  // The lock is available, but the callback has yet to start.
  queueMicrotask(() => controller.abort());
  const next = withFileLock("k", async () => writes.push("next"));
  await next;
  expect(writes).toEqual(["next"]);
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
});
