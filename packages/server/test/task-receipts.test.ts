/**
 * Task retries after a lost HTTP response.
 *
 * - Given a slow send, a retry joins it even past the retention interval. Once accepted,
 *   the receipt lives for that interval and then leaves room for another submission.
 * - Given a full server, an in-flight send still owns its slot and an unnumbered send
 *   still works. Changing the request must never reuse the first receipt.
 * - Given an uncertain failure, a repeat cannot start a second Task. A different
 *   user, authentication method or Session has an independent request number.
 * - Given a known refusal, the same number can send again. A 5xx keeps the number closed.
 * - Given the same fields in a different key order, a retry returns the original receipt.
 *   A changed field under that number is still refused. A long inline field still matches
 *   on retry.
 * - Given one user at their receipt cap, another user can still send. Expired receipts
 *   free that user's slots without waiting for the process table to fill.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { TaskReceipts } from "../src/http/task-receipts.js";

const scope = { userId: "alex", via: "password", sessionId: "chat" };
const message = { clientRequestId: "request-1", input: [{ type: "text", text: "hello" }] };
const accepted = { sessionId: "actual", queued: true };

function pending() {
  let resolve!: (outcome: typeof accepted) => void;
  const promise = new Promise<typeof accepted>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}

describe("Task submission receipts", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps a slow send through acceptance and expires its receipt afterwards", async () => {
    vi.useFakeTimers();
    const receipts = new TaskReceipts(1, 1000);
    const started = pending();
    const initial = receipts.submit(scope, message, () => started.promise);
    const next = { ...message, clientRequestId: "request-2" };
    const other = async () => ({ sessionId: "other" });
    vi.advanceTimersByTime(2000);
    const retry = receipts.submit(scope, message, other);
    await expect(receipts.submit(scope, next, other)).rejects.toMatchObject({ status: 429 });
    await expect(receipts.submit(scope, {}, other)).resolves.toEqual({ sessionId: "other" });
    started.resolve(accepted);
    expect(await Promise.all([initial, retry])).toEqual([accepted, accepted]);
    vi.advanceTimersByTime(999);
    await expect(receipts.submit(scope, message, other)).resolves.toEqual(accepted);
    await expect(receipts.submit(scope, next, other)).rejects.toMatchObject({ status: 429 });
    vi.advanceTimersByTime(1);
    await expect(receipts.submit(scope, next, other)).resolves.toEqual({ sessionId: "other" });
  });

  it("refuses a changed request while the original is still in progress", async () => {
    const receipts = new TaskReceipts();
    const first = pending();
    const send = receipts.submit(scope, message, () => first.promise);
    await expect(
      receipts.submit(scope, { ...message, interrupt: true }, async () => accepted),
    ).rejects.toMatchObject({ status: 400, code: "request_id_mismatch" });
    first.resolve(accepted);
    await expect(send).resolves.toEqual(accepted);
  });

  it("keeps uncertain outcomes scoped to the caller and lets the same number expire", async () => {
    vi.useFakeTimers();
    const receipts = new TaskReceipts(10, 1000);
    const sent: string[] = [];
    const send = async () => {
      sent.push("sent");
      return accepted;
    };
    await expect(
      receipts.submit(scope, message, async () => {
        throw new Error("lost result");
      }),
    ).rejects.toThrow("lost result");
    await expect(receipts.submit(scope, message, send)).rejects.toMatchObject({
      status: 503,
      code: "task_acceptance_unknown",
    });
    expect(sent).toEqual([]);
    for (const other of [{ userId: "bea" }, { via: "token" }, { sessionId: "elsewhere" }]) {
      await expect(receipts.submit({ ...scope, ...other }, message, send)).resolves.toEqual(
        accepted,
      );
    }
    vi.advanceTimersByTime(1000);
    await expect(receipts.submit(scope, message, send)).resolves.toEqual(accepted);
    expect(sent).toHaveLength(4);
  });

  it("releases a known refusal and keeps an unknown failure from starting again", async () => {
    const receipts = new TaskReceipts();
    const sent: string[] = [];
    const send = async () => {
      sent.push("sent");
      return accepted;
    };
    await expect(
      receipts.submit(scope, message, async () => {
        throw new HttpError(409, "task_in_progress", "A Task is already running.");
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(receipts.submit(scope, message, send)).resolves.toEqual(accepted);
    await expect(
      receipts.submit(scope, { ...message, clientRequestId: "request-2" }, async () => {
        throw new HttpError(500, "internal", "The send failed after it may have started.");
      }),
    ).rejects.toMatchObject({ status: 500 });
    await expect(
      receipts.submit(scope, { ...message, clientRequestId: "request-2" }, send),
    ).rejects.toMatchObject({ status: 503, code: "task_acceptance_unknown" });
    expect(sent).toEqual(["sent"]);
  });

  it("treats the same fields in another key order as the same request", async () => {
    const receipts = new TaskReceipts();
    const sent: string[] = [];
    const send = async () => {
      sent.push("sent");
      return accepted;
    };
    await expect(receipts.submit(scope, message, send)).resolves.toEqual(accepted);
    const reordered = { input: message.input, clientRequestId: message.clientRequestId };
    await expect(receipts.submit(scope, reordered, send)).resolves.toEqual(accepted);
    await expect(
      receipts.submit(scope, { interrupt: true, ...reordered }, send),
    ).rejects.toMatchObject({ status: 400, code: "request_id_mismatch" });
    expect(sent).toEqual(["sent"]);
  });

  it("replays a numbered send that carries a long inline field", async () => {
    const receipts = new TaskReceipts();
    const sent: string[] = [];
    const send = async () => {
      sent.push("sent");
      return accepted;
    };
    const bulky = {
      clientRequestId: "request-1",
      input: [{ type: "text", text: "a".repeat(100_000) }],
    };
    await expect(receipts.submit(scope, bulky, send)).resolves.toEqual(accepted);
    await expect(
      receipts.submit(scope, { input: bulky.input, clientRequestId: bulky.clientRequestId }, send),
    ).resolves.toEqual(accepted);
    expect(sent).toEqual(["sent"]);
  });

  it("lets another user send after one user fills their own receipt cap", async () => {
    const receipts = new TaskReceipts(10, 1000, 1);
    const other = { sessionId: "other" };
    await expect(receipts.submit(scope, message, async () => accepted)).resolves.toEqual(accepted);
    await expect(
      receipts.submit(scope, { ...message, clientRequestId: "request-2" }, async () => other),
    ).rejects.toMatchObject({ status: 429, code: "task_receipts_full" });
    await expect(
      receipts.submit({ ...scope, userId: "bea" }, message, async () => other),
    ).resolves.toEqual(other);
    await expect(receipts.submit(scope, {}, async () => other)).resolves.toEqual(other);
  });

  it("reclaims a user's expired receipts so that user can send again", async () => {
    vi.useFakeTimers();
    const receipts = new TaskReceipts(10, 1000, 1);
    const other = { sessionId: "other" };
    await expect(receipts.submit(scope, message, async () => accepted)).resolves.toEqual(accepted);
    await expect(
      receipts.submit(scope, { ...message, clientRequestId: "request-2" }, async () => other),
    ).rejects.toMatchObject({ status: 429 });
    vi.advanceTimersByTime(1000);
    await expect(
      receipts.submit(scope, { ...message, clientRequestId: "request-2" }, async () => other),
    ).resolves.toEqual(other);
  });
});
