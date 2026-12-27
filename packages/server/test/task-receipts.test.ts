/**
 * Task retries after a lost HTTP response.
 *
 * - Given a slow send, a retry joins it even past the retention interval. Once accepted,
 *   the receipt lives for that interval and then leaves room for another submission.
 * - Given a full server, an in-flight send still owns its slot and an unnumbered send
 *   still works. Changing the request must never reuse the first receipt.
 * - Given an uncertain failure, a repeat cannot start a second Task. A different
 *   user, authentication method or Session has an independent request number.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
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
});
