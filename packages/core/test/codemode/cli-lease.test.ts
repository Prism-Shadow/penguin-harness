/**
 * - A request with another command's credentials never starts the executor.
 * - Closing the CLI connection aborts work already admitted to the Session.
 */
import { expect, it, vi } from "vitest";
import { openCodemodeCliLease } from "../../src/codemode/cli-lease.js";
import type { CodemodeResult } from "../../src/codemode/protocol.js";

const completed: CodemodeResult = { status: "completed", output: 1, output_truncated: false };

function submit(lease: string, signal?: AbortSignal, credential = lease) {
  const [port] = lease.split(":");
  return fetch(`http://127.0.0.1:${port}/codemode`, {
    method: "POST",
    headers: { authorization: `Bearer ${credential.split(":")[1]}` },
    body: JSON.stringify({ code: "return 1;" }),
    ...(signal ? { signal } : {}),
  });
}

it("rejects a credential issued for a different foreground command", async () => {
  const execute = vi.fn(async () => completed);
  const lease = await openCodemodeCliLease(execute);
  const other = await openCodemodeCliLease(execute);
  try {
    const refused = await submit(lease.value, undefined, other.value);
    expect(refused.status).toBe(403);
    expect(execute).not.toHaveBeenCalled();
    expect((await submit(lease.value)).status).toBe(200);
    expect(execute).toHaveBeenCalledOnce();
  } finally {
    await Promise.all([lease.close(), other.close()]);
  }
});

it("aborts admitted work when the client disconnects", async () => {
  let started!: (signal: AbortSignal) => void;
  let cancelled!: () => void;
  const startedSignal = new Promise<AbortSignal>((resolve) => (started = resolve));
  const cancelledSignal = new Promise<void>((resolve) => (cancelled = resolve));
  const lease = await openCodemodeCliLease(async (_request, signal) => {
    started(signal);
    await new Promise<void>((resolve) =>
      signal.addEventListener("abort", () => resolve(), { once: true }),
    );
    cancelled();
    return { ...completed, status: "aborted" };
  });
  const client = new AbortController();
  try {
    const error = submit(lease.value, client.signal).catch((reason: unknown) => reason);
    const signal = await startedSignal;
    client.abort();
    await cancelledSignal;
    expect(signal.aborted).toBe(true);
    expect(await error).toMatchObject({ name: "AbortError" });
  } finally {
    await lease.close();
  }
});
