/**
 * Recalling a queued message reads its attachments back from the scratchpad.
 *
 * - Given an attachment still in place, when it is recalled, then its bytes come back as the
 *   data URL the composer submits.
 * - Given an attachment the model replaced with a link (it writes the scratchpad), when it is
 *   recalled, then it is left out, and nothing the link points at comes back.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readRecalledFiles } from "../src/http/task-attachments.js";

describe("recalled attachments", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-recall-"));
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("come back as data URLs while they are the files that were attached", async () => {
    const file = path.join(dir, "note.txt");
    await fs.writeFile(file, "hello");
    expect(
      await readRecalledFiles([{ fileName: "note.txt", path: file, mime: "text/plain" }]),
    ).toEqual([
      {
        fileName: "note.txt",
        dataUrl: `data:text/plain;base64,${Buffer.from("hello").toString("base64")}`,
      },
    ]);
  });

  // skipIf(win32): creating a symlink there needs a privilege the CI user does not hold.
  it.skipIf(process.platform === "win32")(
    "leave out one replaced by a link, and nothing it points at comes back",
    async () => {
      const secret = path.join(dir, "outside.txt");
      await fs.writeFile(secret, "secret");
      const kept = path.join(dir, "kept.txt");
      await fs.writeFile(kept, "kept");
      const swapped = path.join(dir, "swapped.txt");
      await fs.symlink(secret, swapped);

      const recalled = await readRecalledFiles([
        { fileName: "swapped.txt", path: swapped, mime: "text/plain" },
        { fileName: "kept.txt", path: kept, mime: "text/plain" },
      ]);
      expect(recalled.map((f) => f.fileName)).toEqual(["kept.txt"]);
    },
  );
});
