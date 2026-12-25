/**
 * extractTarballToDirectory settles only once every file it opened is closed
 * (plugin/tarball.ts):
 *
 * - A refused archive rejects only after every write stream the extraction opened has closed,
 *   so a caller that removes the directory right after the refusal does not race files still
 *   being opened (on macOS that race surfaced as ENOTEMPTY in place of the refusal).
 * - A clean extraction resolves only after its files are closed, too.
 *
 * Every write stream's close is held behind a gate, so "has the promise settled before the
 * files closed" is asked directly rather than left to a file system's timing.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extractTarballToDirectory, TarballError } from "../src/tarball.js";
import { packageTarball, tarball } from "./fixtures/npm-tarball.js";

const hold = vi.hoisted(() => ({
  /** While set, every write stream's close waits for it. */
  gate: null as Promise<void> | null,
  /** Write streams whose close is waiting on the gate. */
  held: 0,
}));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const createWriteStream = ((...args: Parameters<typeof actual.createWriteStream>) => {
    const ws = actual.createWriteStream(...args);
    const destroy = ws._destroy.bind(ws);
    ws._destroy = (err, callback) => {
      const gate = hold.gate;
      if (gate === null) {
        destroy(err, callback);
        return;
      }
      hold.held += 1;
      destroy(err, (closeErr) => void gate.then(() => callback(closeErr)));
    };
    return ws;
  }) as typeof actual.createWriteStream;
  return { ...actual, default: { ...actual, createWriteStream }, createWriteStream };
});

const roots: string[] = [];
afterEach(() => {
  hold.gate = null;
  hold.held = 0;
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

/** A scratch directory holding `archive` as a file, and the destination to extract it into. */
function staged(archive: Uint8Array): { file: string; dest: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-tgz-close-"));
  roots.push(root);
  const file = path.join(root, "asset.tgz");
  fs.writeFileSync(file, archive);
  return { file, dest: path.join(root, "package") };
}

/** A gate the test opens by hand. */
function closedGate(): { open: () => void } {
  let open!: () => void;
  hold.gate = new Promise<void>((done) => {
    open = done;
  });
  return { open };
}

/** Lets every pending timer-free callback run. */
const settleTurns = async (turns = 5) => {
  for (let i = 0; i < turns; i += 1) await new Promise<void>((done) => setImmediate(done));
};

/** The promise's outcome, readable without awaiting it: null while pending. */
function watch<T>(promise: Promise<T>): { readonly outcome: unknown; done: Promise<unknown> } {
  const state = { outcome: null as unknown, done: Promise.resolve() as Promise<unknown> };
  state.done = promise.then(
    (value) => (state.outcome = { value }),
    (error: unknown) => (state.outcome = { error }),
  );
  return state;
}

describe("extractTarballToDirectory, the files it opened", () => {
  it("rejects a refused archive only after every file it opened is closed", async () => {
    const { file, dest } = staged(
      tarball([
        { path: "package/package.json", data: JSON.stringify({ name: "p", version: "1.0.0" }) },
        { path: "package/lib/a.js", data: "export {};\n" },
        { path: "package/../escape.txt", data: "out" },
      ]),
    );
    const gate = closedGate();
    const run = watch(extractTarballToDirectory(file, dest));

    // Both write streams have been told to close (the refusal destroyed or ended them) …
    await expect.poll(() => hold.held).toBe(2);
    await settleTurns();
    // … and the refusal waits for them.
    expect(run.outcome).toBeNull();

    gate.open();
    await run.done;
    const { error } = run.outcome as { error: unknown };
    expect(error).toBeInstanceOf(TarballError);
    expect((error as Error).message).toContain("climbs out of the package");
    // The caller's cleanup straight after the refusal leaves nothing behind.
    fs.rmSync(dest, { recursive: true, force: true });
    expect(fs.existsSync(dest)).toBe(false);
  });

  it("resolves a clean extraction only after its files are closed", async () => {
    const { file, dest } = staged(
      packageTarball({
        "package.json": JSON.stringify({ name: "p", version: "1.0.0" }),
        "lib/a.js": "export {};\n",
      }),
    );
    const gate = closedGate();
    const run = watch(extractTarballToDirectory(file, dest));

    await expect.poll(() => hold.held).toBe(2);
    await settleTurns();
    expect(run.outcome).toBeNull();

    gate.open();
    await run.done;
    const { value } = run.outcome as {
      value: Awaited<ReturnType<typeof extractTarballToDirectory>>;
    };
    expect(value.files.sort()).toEqual(["lib/a.js", "package.json"]);
    expect(fs.readFileSync(path.join(dest, "lib", "a.js"), "utf8")).toBe("export {};\n");
  });
});
