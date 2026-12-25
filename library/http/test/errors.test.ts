/**
 * What an exception a route did not expect answers (http/errors.ts `handleError`).
 *
 * - Given a full disk, whether a file or the database met it, the answer is a 507 `disk_full` that
 *   says so, and the log has the stack.
 * - Given any other exception, the answer is a 500 that tells nothing of it.
 */
import { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import { handleError } from "../src/errors.js";

afterEach(() => vi.restoreAllMocks());

/** The answer to a request whose route ends in `fail`. */
async function answerTo(fail: () => void): Promise<{ status: number; code: string }> {
  const app = new Hono();
  app.onError(handleError);
  app.get("/", (c) => {
    fail();
    return c.body(null, 204);
  });
  const res = await app.request("/");
  const { error } = (await res.json()) as { error: { code: string } };
  return { status: res.status, code: error.code };
}

it.each<[string, () => void]>([
  [
    "a file",
    () => {
      throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    },
  ],
  [
    "the database",
    () => {
      const db = new DatabaseSync(":memory:");
      db.exec("CREATE TABLE t (x); PRAGMA max_page_count = 2");
      db.prepare("INSERT INTO t VALUES (?)").run("x".repeat(100_000));
    },
  ],
])("a full disk met by %s is answered as one", async (_what, fail) => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  expect(await answerTo(fail)).toEqual({ status: 507, code: "disk_full" });
  expect(logged).toHaveBeenCalledOnce();
});

it("any other exception stays a 500", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const fail = () => {
    throw Object.assign(new Error("EISDIR"), { code: "EISDIR" });
  };
  expect(await answerTo(fail)).toEqual({ status: 500, code: "internal" });
});
