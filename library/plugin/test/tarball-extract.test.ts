import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as tar from "tar";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { extractTarballToDirectory } from "../src/tarball.js";

describe("extractTarballToDirectory", () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-tarball-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("extracts every file when one backpressures the source as it ends", async () => {
    const asset = randomBytes(200_000);
    fs.mkdirSync(path.join(root, "package"));
    fs.writeFileSync(path.join(root, "package", "asset.bin"), asset);
    fs.writeFileSync(path.join(root, "package", "package.json"), "{}");
    const archive = path.join(root, "package.tgz");
    await tar.c({ gzip: true, file: archive, cwd: root }, [
      "package/asset.bin",
      "package/package.json",
    ]);

    const out = path.join(root, "out");
    const result = await extractTarballToDirectory(archive, out);

    expect(result.manifestText).toBe("{}");
    expect(fs.readFileSync(path.join(out, "asset.bin")).equals(asset)).toBe(true);
  });
});
