/** Exercise the release composer, bootstrap and packed installer at their public boundaries. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import * as tar from "tar";
import { parseManifest, SUPPORTED_TARGETS } from "../../library/bootstrap/src/manifest.ts";
import { packArchive } from "../asset-archives.mjs";
import { composeManifest } from "../pack-harness-release.mjs";
import { packInstaller } from "../pack-installer.mjs";

const run = promisify(execFile);
const runtime = "@prismshadow/penguin-runtime-node-linux-x64";
const host = "@prismshadow/penguin-host";
const web = "@prismshadow/penguin-web";
const app = "@prismshadow/penguin-app";
const lib = "@prismshadow/penguin-library-setting";
const serverDist = "penguin/lib/node_modules/@prismshadow/penguin-server/dist";
const version = "1.2.3";
const hash = (bytes) => createHash("sha512").update(bytes).digest();

it("bootstrap reads the release composer's pins and main on every supported target", () => {
  for (const target of SUPPORTED_TARGETS) {
    const packages = [
      { role: "runtime", name: `@prismshadow/penguin-runtime-node-${target}`, version },
      { role: "host", name: `${host}-${target}`, version },
      { role: "web", name: web, version },
      { role: "plugin", name: app, version },
    ];
    const pins = packages.map(({ name }) => ({
      name,
      version,
      integrity: "sha512-" + hash(name).toString("base64"),
    }));
    const doc = composeManifest({ version, target, main: app, packages }, pins);
    const release = parseManifest(Buffer.from(doc), { expectedTarget: target });
    assert.equal(release.main, app);
    assert.equal(release.runtime.integrity, pins[0].integrity);
    assert.equal(release.host.name, packages[1].name);
    const read = (changes) =>
      parseManifest(Buffer.from(JSON.stringify({ ...JSON.parse(doc), ...changes })));
    for (const main of [web, packages[0].name, "./app.js", "@prismshadow/penguin-hmr"]) {
      assert.throws(() => read({ main }), /main/);
    }
    assert.throws(() => read({ version: "^1.2.3" }), /invalid manifest version/);
    assert.throws(
      () => read({ target: target === "linux-x64" ? "darwin-arm64" : "linux-x64" }),
      /runtime/,
    );
  }
});

// Exercise the shell with a real executable on the matching platform.
const skip =
  process.platform !== "linux" ||
  process.arch !== "x64" ||
  Number(process.versions.node.split(".")[0]) < 24;
it("installs a pinned release", { skip }, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-installer-"));
  const p = (...names) => path.join(root, ...names);
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const blobs = new Map();
  function publish(role, name, bytes) {
    const digest = hash(bytes);
    blobs.set("/blob/v1/sha512:" + digest.toString("base64url"), bytes);
    return { role, name, version, integrity: "sha512-" + digest.toString("base64") };
  }
  async function archive(role, name, files) {
    const entries = [];
    for (const [rel, body] of Object.entries(files)) {
      const abs = p("src", rel);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, body);
      entries.push({ rel, abs, exec: rel === "penguin/bin/penguin" || rel === "package/bin/node" });
    }
    return publish(role, name, await packArchive(entries));
  }
  let hits = 0;
  let redirect = false;
  const server = http.createServer((req, res) => {
    hits++;
    if (redirect) return res.writeHead(302, { location: "/redirected" }).end();
    const body = blobs.get(req.url);
    res.writeHead(body ? 200 : 404).end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  const url = `http://127.0.0.1:${server.address().port}`;

  const node = await archive("runtime", runtime, {
    "package/bin/node": `#!/bin/sh\nexec '${process.execPath.replaceAll("'", "'\\''")}' "$@"\n`,
    "package/package.json": JSON.stringify({
      name: runtime,
      version,
      os: ["linux"],
      cpu: ["x64"],
      penguin: {
        kind: "runtime",
        runtime: "node",
        executable: "bin/node",
        os: ["linux"],
        arch: ["x64"],
      },
    }),
  });
  const program = {
    "penguin/bin/penguin": "#!/bin/sh\nprintf 'v1.2.3\\n'\n",
    "penguin/lib/package.json": JSON.stringify({ name: "penguin-host", version }),
    "penguin/lib/dist/penguin.js": "export {};\n",
    "penguin/package-manifest.json": JSON.stringify({ schemaVersion: 1, target: "linux-x64" }),
  };
  const serverPkg = await archive("host", host, program);
  const ui = await archive("web", web, { "penguin/web/index.html": "<!doctype html>\n" });
  const pkgJson = (name) =>
    JSON.stringify({
      name,
      version,
      type: "module",
      main: "./index.js",
      exports: { ".": { import: "./index.js" } },
    });
  const entry =
    'throw new Error("do not run main at install time");\nexport const hotPlatform = {};\n';
  const plugin = await archive("plugin", app, {
    "package/package.json": pkgJson(app),
    "package/index.js": entry,
    "package/LICENSE": "MIT",
  });
  async function manifest(name, packages, main = host) {
    const file = p(name + ".json");
    await fs.writeFile(
      file,
      JSON.stringify({ schemaVersion: 1, version, target: "linux-x64", main, packages }),
    );
    return file;
  }
  const packages = [node, serverPkg, ui, plugin];
  const release = await manifest("release", packages);
  const { installerPath, scriptPath } = await packInstaller({
    outDir: p("installer"),
    manifestPath: release,
  });
  const { bootstrap } = await import(pathToFileURL(installerPath).href);
  const stage = (file, dir, cache = "cache") => bootstrap(file, url, p(dir), p(cache));
  const install = (file, dir) =>
    run("sh", [scriptPath, "--manifest", file, "--registry", url, "--no-modify-path"], {
      env: {
        PATH: process.env.PATH,
        HOME: p("home"),
        PENGUIN_INSTALL_DIR: p(dir),
        PENGUIN_HOME: p(dir + "-home"),
      },
      timeout: 30000,
    });
  const missing = (...names) => assert.rejects(fs.lstat(p(...names)), { code: "ENOENT" });

  await t.test("a warm install reuses the CLI cache, not the previous stage", async () => {
    const { stdout } = await run(
      process.execPath,
      [installerPath, release, url, p("cli"), p("cache"), version, node.integrity],
      { env: {}, timeout: 30000 },
    );
    assert.equal(stdout.trim(), version);
    assert.equal(hits, packages.length);
    assert.equal((await stage(release, "warm")).main, host);
    const prefix = JSON.parse(await fs.readFile(p("warm/penguin/lib/plugins/package.json")));
    assert.deepEqual(prefix.dependencies, { [app]: version });
    assert.equal(hits, packages.length);
    await missing("cli/penguin/package-manifest.json");
    await assert.rejects(stage(release, "warm"), /must be an empty/);
    await assert.rejects(
      bootstrap(release, url, p("pin"), p("cache"), {
        expectedRuntime: { version: "9.9.9", integrity: node.integrity },
      }),
      /does not match bootstrap runtime pin/,
    );
    await missing("pin");
    await fs.mkdir(p("empty"));
    await fs.symlink(p("empty"), p("alias"));
    await assert.rejects(stage(release, "empty", "alias"), /physically disjoint/);
  });

  await t.test("a rejected main leaves both the working installation and Home intact", async () => {
    await install(release, "working");
    const identity = p("working/lib/.install-identity.json");
    const before = await fs.readFile(identity, "utf8");
    assert.deepEqual(JSON.parse(before), {
      runtime: node.integrity,
      host: serverPkg.integrity,
      main: host,
      web: ui.integrity,
      assets: {},
      plugins: { [app]: plugin.integrity },
    });
    await fs.mkdir(p("working-home"), { recursive: true });
    await fs.writeFile(p("working-home/data"), "keep");
    const bad = await manifest("bad-main", packages, app);
    await assert.rejects(install(bad, "working"), {
      stderr: /does not carry valid .*harness\.json/,
    });
    assert.equal(await fs.readFile(identity, "utf8"), before);
    assert.equal(await fs.readFile(p("working-home/data"), "utf8"), "keep");
  });

  await t.test(
    "the selected main supplies standalone platform bytes without executing them",
    async () => {
      const carried = {
        ...program,
        "penguin/lib/dist/hmr/harness.json": JSON.stringify({
          platform: { bundle: "store/platform/old.mjs" },
          cli: { bundle: "store/cli/old.mjs" },
          web: { manifest: "store/web/old.webz" },
        }),
        "penguin/lib/dist/hmr/store/platform/old.mjs": "export const hotPlatform = {};",
        "penguin/lib/dist/hmr/store/cli/old.mjs": "export function cli() {}",
        "penguin/lib/dist/hmr/store/web/old.webz": "stub",
      };
      const builtIn = await archive("host", host, carried);
      await stage(await manifest("app", [node, builtIn, ui, plugin], app), "app");
      const hmr = p("app/penguin/lib/dist/hmr");
      const { platform } = JSON.parse(await fs.readFile(path.join(hmr, "harness.json")));
      assert.equal(await fs.readFile(path.join(hmr, platform.bundle), "utf8"), entry);
      await missing("app/penguin/lib/dist/hmr/store/platform/old.mjs");

      const split = await archive("host", host, {
        ...carried,
        [`${serverDist}/app-plugins/package.json`]: JSON.stringify({
          dependencies: { [lib]: version },
        }),
      });
      const selectLib = async (code) => {
        const library = await archive("library", lib, {
          "package/package.json": pkgJson(lib),
          "package/index.js": code,
          "package/chunk.js": "export {};",
        });
        await stage(await manifest("lib", [node, split, ui, library], lib), "lib");
        return library;
      };
      await assert.rejects(selectLib("export {};"), /does not export 'hotPlatform'/);
      await assert.rejects(
        selectLib('import "./chunk.js"; export const hotPlatform = {};'),
        /non-builtin static import/,
      );
      const library = await selectLib(entry);
      const id = JSON.parse(await fs.readFile(p("lib/penguin/lib/.install-identity.json")));
      assert.equal(id.main, lib);
      assert.equal(id.mainIntegrity, library.integrity);
      const appDir = p("lib", serverDist, "app-plugins");
      const proof = JSON.parse(await fs.readFile(path.join(appDir, "package.json")));
      assert.equal(proof.penguinLibraryIntegrity[lib].integrity, library.integrity);
      assert.match(proof.penguinLibraryIntegrity[lib].filesSha256, /^[0-9a-f]{64}$/);

      const duplicate = await archive("host", host, {
        ...carried,
        [`${serverDist}/app-plugins/package.json`]: JSON.stringify({
          dependencies: { [lib]: version },
        }),
        [`${serverDist}/app-plugins/${lib}/package.json`]: pkgJson(lib),
      });
      await assert.rejects(
        stage(await manifest("duplicate", [node, duplicate, ui, library]), "duplicate"),
        /tarball collision/,
      );
    },
  );

  await t.test("an ordinary plugin still needs its declared dependencies", async () => {
    const pkg = await archive("plugin", app, {
      "package/package.json": JSON.stringify({
        ...JSON.parse(pkgJson(app)),
        dependencies: { hono: "^4" },
      }),
      "package/index.js": entry,
    });
    await assert.rejects(
      stage(await manifest("needs-npm", [node, serverPkg, ui, pkg]), "needs-npm"),
      /needs npm to install: it depends on hono/,
    );
  });

  await t.test("a program with no carried store cannot replace a working Home", async () => {
    await fs.mkdir(p("busy-home"));
    await fs.writeFile(p("busy-home/server.owner"), "live");
    await assert.rejects(install(release, "busy"), { stderr: /non-empty or unsafe Home/ });
    await missing("busy/bin");
    await fs.symlink(p("busy-home"), p("link-home"));
    await assert.rejects(install(release, "link"), { stderr: /non-empty or unsafe Home/ });
    await fs.mkdir(p("previous/lib/dist/hmr"), { recursive: true });
    await assert.rejects(install(release, "previous"), { stderr: /without lib\/dist\/hmr/ });
  });

  await t.test(
    "a package cannot replace another role's files or escape through links",
    async () => {
      for (const [role, name, rel, reason] of [
        ["plugin", app, "penguin/bin/penguin", /outside package\//],
        ["library", lib, serverDist + "/index.js", /outside package\//],
        [
          "asset",
          "@prismshadow/penguin-hmr-assets",
          serverDist + "/carried-image.js",
          /outside allowed roots/,
        ],
        ["web", web, "penguin/lib/dist/penguin.js", /outside allowed roots/],
      ]) {
        const bad = await archive(role, name, { [rel]: "unexpected" });
        const file = await manifest(role, [...packages.filter((e) => e.role !== role), bad]);
        await assert.rejects(stage(file, "bad-" + role), reason);
        await missing("bad-" + role);
      }
      await fs.mkdir(p("package/a/b"), { recursive: true });
      await fs.writeFile(p("package/package.json"), pkgJson(app));
      await fs.symlink("../..", p("package/a/b/up"));
      await fs.symlink("a/b/up/..", p("package/escape"));
      await tar.c({ gzip: true, cwd: root, file: p("chain.tgz") }, ["package"]);
      const chain = publish("plugin", app, await fs.readFile(p("chain.tgz")));
      const file = await manifest("chain", [node, serverPkg, ui, chain]);
      await assert.rejects(stage(file, "chain"), {
        name: "PackageAdmissionError",
        message: /symlink/,
      });
      await missing("chain");
    },
  );

  await t.test("a redirect or wrong bytes never install or poison the cache", async () => {
    redirect = true;
    const before = hits;
    await assert.rejects(stage(release, "redirect", "redirect-cache"), /refused HTTP redirect/);
    await assert.rejects(install(release, "redirected"), { stderr: /refused HTTP redirect/ });
    assert.equal(hits - before, 2);
    redirect = false;
    const key = (pkg) =>
      "/blob/v1/sha512:" + Buffer.from(pkg.integrity.slice(7), "base64").toString("base64url");
    blobs.set(key(ui), Buffer.from("wrong web"));
    await assert.rejects(stage(release, "wrong", "wrong-cache"), /SHA-512 mismatch/);
    await missing("wrong");
    blobs.set(key(node), Buffer.from("truncated"));
    await assert.rejects(stage(release, "truncated", "cold-cache"), /SHA-512 mismatch/);
    assert.deepEqual(await fs.readdir(p("cold-cache")), []);
    await assert.rejects(install(release, "bad"), { stderr: /SHA-512 checksum mismatch/ });
    await missing("bad/bin");
    await missing("bad/node");
    await missing("bad-home");
  });
});
