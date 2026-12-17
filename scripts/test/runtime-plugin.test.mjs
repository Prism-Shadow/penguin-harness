/** Essential verification for Linux x64 runtime plugin packing and staging bootstrap. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fsp from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import * as tar from "tar";
import { packArchive } from "../asset-archives.mjs";
import { packRuntimePlugin } from "../pack-runtime-plugin.mjs";

const runFile = promisify(execFile);
const RUNTIME = "@prismshadow/penguin-runtime-node-linux-x64";
const SKIP =
  process.platform !== "linux" ||
  process.arch !== "x64" ||
  Number(process.versions.node.split(".")[0]) < 24;

async function packFiles(dir, files) {
  const entries = [];
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, body, "utf8");
    entries.push({ rel, abs, exec: rel === "penguin/bin/penguin" });
  }
  return packArchive(entries);
}

it("packs reproducibly and stages via bundled Node CLI and ESM", { skip: SKIP }, async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-runtime-test-"));
  const p = (...segs) => path.join(root, ...segs);
  let server;
  try {
    for (const id of ["na", "nb"]) {
      await fsp.mkdir(p(id, "bin"), { recursive: true });
      await fsp.symlink(process.execPath, p(id, "bin", "node"));
      await fsp.writeFile(p(id, "LICENSE"), "MIT License (Node.js fixture)\n");
    }
    const r1 = await packRuntimePlugin({ nodeDir: p("na"), version: "1.2.3", outDir: p("oa") });
    const r2 = await packRuntimePlugin({ nodeDir: p("nb"), version: "1.2.3", outDir: p("ob") });
    await packRuntimePlugin({ nodeDir: p("na"), version: "1.2.3", outDir: p("oa") });
    const rtTgz = await fsp.readFile(p("oa", r1.tgzName));
    assert.equal(r1.integrity, r2.integrity);
    assert.ok(rtTgz.equals(await fsp.readFile(p("ob", r2.tgzName))));
    assert.ok(rtTgz.equals(await fsp.readFile(p("oa", "blob", "v1", `sha512:${r1.blobKey}`))));
    const rtJson = JSON.parse(await fsp.readFile(p("oa", "runtime.json"), "utf8"));
    assert.deepEqual(rtJson, { name: RUNTIME, version: "1.2.3", integrity: r1.integrity });
    const conflict = packRuntimePlugin({ nodeDir: p("na"), version: "1.2.4", outDir: p("oa") });
    await assert.rejects(conflict, /Refusing to overwrite conflicting release/);

    await fsp.mkdir(p("unpacked"), { recursive: true });
    await tar.x({ file: p("oa", r1.tgzName), cwd: p("unpacked") });
    const nodeBin = p("unpacked", "package", "bin", "node");
    const bootFile = p("unpacked", "package", "bootstrap.mjs");
    assert.notEqual((await fsp.lstat(nodeBin)).mode & 0o111, 0);
    const hostTgz = await packFiles(p("src-h"), {
      "penguin/bin/penguin": "#!/bin/sh\nexit 0\n",
      "penguin/lib/package.json": JSON.stringify({ name: "penguin-host", version: "1.2.3" }),
    });
    const webTgz = await packFiles(p("src-w"), { "penguin/web/index.html": "<!doctype html>\n" });
    const blobs = new Map();
    const rows = [
      ["runtime", RUNTIME, rtTgz],
      ["host", "@prismshadow/penguin-host", hostTgz],
      ["web", "@prismshadow/penguin-web", webTgz],
    ].map(([role, name, bytes]) => {
      const d = createHash("sha512").update(bytes).digest();
      blobs.set(d.toString("base64url"), bytes);
      return `${role}\t${name}\t1.2.3\tsha512-${d.toString("base64")}`;
    });
    let hits = 0;
    server = http.createServer((req, res) => {
      hits += 1;
      const body = req.url?.startsWith("/blob/v1/sha512:") ? blobs.get(req.url.slice(16)) : null;
      res.writeHead(body ? 200 : 404, { connection: "close" }).end(body ?? undefined);
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${server.address().port}`;
    const manifest = p("manifest.tsv");
    await fsp.writeFile(manifest, `penguin-harness\t1\t1.2.3\tlinux-x64\n${rows.join("\n")}\n`);
    await runFile(nodeBin, [bootFile, manifest, url, p("s-cli"), p("cache")], {
      env: {},
      timeout: 30_000,
    });
    assert.equal(hits, 3);
    assert.ok((await fsp.lstat(p("s-cli", "penguin", "node", "bin", "node"))).isFile());
    const { bootstrap } = await import(pathToFileURL(bootFile).href);
    const want = { version: "1.2.3", target: "linux-x64", penguinDir: p("s-esm", "penguin") };
    assert.deepEqual(await bootstrap(manifest, url, p("s-esm"), p("cache")), want);
    assert.equal(hits, 3);
    await assert.rejects(bootstrap(manifest, url, p("s-esm"), p("cache")), /must be an empty/);
    blobs.set([...blobs.keys()][2], hostTgz);
    await assert.rejects(bootstrap(manifest, url, p("s-bad"), p("c-bad")), /SHA-512 mismatch/);
  } finally {
    if (server) await new Promise((r) => server.close(r));
    await fsp.rm(root, { recursive: true, force: true });
  }
});
