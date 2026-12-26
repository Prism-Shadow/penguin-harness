/**
 * extractTarballToDirectory unpacks a package whose files outgrow a write stream's buffer
 * (plugin/tarball.ts):
 *
 * - A tarball of a few MB whose large text files are followed by small ones (a workbench carrying
 *   base64 previews, as `npm pack` writes it) unpacks whole: every file lands with its bytes, and
 *   the promise settles. A file that fills its write stream on its last chunk is ended at once
 *   and never drains, so reading must not wait for that drain.
 * - The same package over the unpacked cap the caller passes is refused with the cap as reason.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { extractTarballToDirectory, TarballError } from "../src/tarball.js";
import { packageTarball } from "./fixtures/npm-tarball.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

/** A scratch directory holding `archive` as a file, and the destination to extract it into. */
function staged(archive: Uint8Array): { file: string; dest: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-tgz-large-"));
  roots.push(root);
  const file = path.join(root, "package.tgz");
  fs.writeFileSync(file, archive);
  return { file, dest: path.join(root, "package") };
}

/** About `bytes` of base64 text, which gzip shrinks by only a quarter. */
const base64Text = (bytes: number) => randomBytes(Math.ceil((bytes * 3) / 4)).toString("base64");

/**
 * The shape of a design-style workbench as `npm pack` writes it: a dozen previews of ~220 KB of
 * base64 each, a megabyte of text gzip inflates in one burst, then small files.
 */
const FILES: Record<string, string> = {
  "package.json": JSON.stringify({ name: "@acme/styles", version: "0.1.0" }),
  ...Object.fromEntries(
    Array.from({ length: 12 }, (_, i) => [
      `workbenches/styles/styles/style-${i}/preview.webp.b64`,
      base64Text(220 * 1024),
    ]),
  ),
  "workbenches/styles/catalog.txt": "style, tone, accent\n".repeat(50_000),
  "workbenches/styles/index.html": "<!doctype html><title>Styles</title>\n",
  "README.md": "# Styles\n",
};

describe("extractTarballToDirectory, a package of a few MB", () => {
  it("unpacks every file of a tarball whose large text files come before small ones", async () => {
    const archive = packageTarball(FILES);
    expect(archive.byteLength).toBeGreaterThan(1.5 * 1024 * 1024);
    const { file, dest } = staged(archive);

    const extracted = await extractTarballToDirectory(file, dest, {
      maxUnpackedBytes: 50 * 1024 * 1024,
      maxFiles: 2000,
    });

    expect(extracted.files.sort()).toEqual(Object.keys(FILES).sort());
    expect(extracted.manifestText).toBe(FILES["package.json"]);
    for (const [rel, text] of Object.entries(FILES)) {
      expect(fs.readFileSync(path.join(dest, ...rel.split("/")), "utf8")).toBe(text);
    }
  });

  it("refuses the same package past the unpacked cap the caller passes, naming the cap", async () => {
    const { file, dest } = staged(packageTarball(FILES));

    const refused = extractTarballToDirectory(file, dest, { maxUnpackedBytes: 1024 * 1024 });

    await expect(refused).rejects.toBeInstanceOf(TarballError);
    await expect(refused).rejects.toThrow("unpacks to more than 1 MB");
  });
});
