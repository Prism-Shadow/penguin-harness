/** Essential verification for Linux x64 Node-only runtime plugin packing. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { packRuntimePlugin } from "../pack-runtime-plugin.mjs";

const RUNTIME = "@prismshadow/penguin-runtime-node-linux-x64";
const major = Number(process.versions.node.split(".")[0]);
const SKIP = process.platform !== "linux" || process.arch !== "x64" || major < 24;

it("packs Node reproducibly without an installer", { skip: SKIP }, async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-runtime-test-"));
  const p = (...segs) => path.join(root, ...segs);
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
    await fsp.mkdir(p("unpacked"));
    execFileSync("tar", ["-xzf", p("oa", r1.tgzName), "-C", p("unpacked")], { timeout: 10_000 });
    const pkgDir = p("unpacked", "package");
    const files = (await fsp.readdir(pkgDir, { recursive: true })).sort();
    assert.deepEqual(files, ["LICENSE", "NODE-LICENSE", "bin", "bin/node", "package.json"]);
    const pkg = JSON.parse(await fsp.readFile(path.join(pkgDir, "package.json"), "utf8"));
    assert.equal(pkg.exports, undefined);
    assert.equal(pkg.penguin?.entry, undefined);
    assert.equal(pkg.penguin?.executable, "bin/node");
    const nodeBin = path.join(pkgDir, pkg.penguin.executable);
    assert.ok((await fsp.lstat(nodeBin)).isFile());
    const out = execFileSync(nodeBin, ["-p", "process.version"], { env: {}, timeout: 10_000 });
    assert.equal(out.toString("utf8").trim(), process.version);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});
