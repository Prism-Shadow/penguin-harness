/** Verification for M2->M3 manifest contract, role-subtree staging, and manifest installation. */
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
import { parseManifest, SUPPORTED_TARGETS } from "../../library/bootstrap/src/manifest.ts";
import { packArchive } from "../asset-archives.mjs";
import { composeManifest } from "../pack-harness-release.mjs";
import { packInstaller } from "../pack-installer.mjs";

const runFile = promisify(execFile);
const RUNTIME = "@prismshadow/penguin-runtime-node-linux-x64";
const APP_PKG = "@prismshadow/penguin-app";
const APP_DIR = `penguin/lib/plugins/node_modules/${APP_PKG}`;
const SERVER_DIST = "penguin/lib/node_modules/@prismshadow/penguin-server/dist";
const CARRIED_MOD = `${SERVER_DIST}/carried-image.js`;
const SKIP =
  process.platform !== "linux" ||
  process.arch !== "x64" ||
  Number(process.versions.node.split(".")[0]) < 24;
const sri = (seed) => `sha512-${createHash("sha512").update(seed).digest("base64")}`;
const shQuote = (s) => `'${s.replace(/'/g, "'\\''")}'`;

async function packFiles(dir, files) {
  const entries = [];
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, body, "utf8");
    entries.push({ rel, abs, exec: rel === "penguin/bin/penguin" || rel === "package/bin/node" });
  }
  return packArchive(entries);
}

it("aligns M2 composition with M3 manifest parsing across targets and neutral packages", () => {
  const row = (name, v = "1.2.3") => ({ name, version: v, integrity: sri(`${name}@${v}`) });
  for (const target of SUPPORTED_TARGETS) {
    const rt = `@prismshadow/penguin-runtime-node-${target}`;
    const other = target === "linux-x64" ? "darwin-arm64" : "linux-x64";
    for (const host of ["@prismshadow/penguin-server", `@prismshadow/penguin-host-${target}`]) {
      const pkgs = [
        { role: "runtime", name: rt, version: "1.2.3" },
        { role: "host", name: host, version: "1.2.3" },
        { role: "web", name: "@prismshadow/penguin-web", version: "1.2.3" },
        { role: "plugin", name: APP_PKG, version: "1.2.3" },
      ];
      const rel = { version: "1.2.3", target, main: APP_PKG, packages: pkgs };
      const bytes = Buffer.from(
        composeManifest(
          rel,
          pkgs.map((e) => row(e.name)),
        ),
        "utf8",
      );
      const parsed = parseManifest(bytes, { expectedTarget: target });
      assert.deepEqual([parsed.target, parsed.runtime.name, parsed.host.name], [target, rt, host]);
      assert.throws(() => parseManifest(bytes, { expectedTarget: other }), /invalid manifest/);
    }
  }

  const neutralPkgs = [
    { role: "runtime", name: RUNTIME, version: "1.2.3" },
    { role: "host", name: "@prismshadow/penguin-host-linux-x64", version: "1.2.3" },
    { role: "web", name: "@prismshadow/penguin-web", version: "1.2.3" },
    { role: "plugin", name: "@any/platform-compat-darwin-arm64", version: "1.2.3" },
    { role: "plugin", name: "@prismshadow/penguin-runtime-helper", version: "1.2.3" },
  ];
  const neutralJson = composeManifest(
    { version: "1.2.3", main: "@any/platform-compat-darwin-arm64", packages: neutralPkgs },
    neutralPkgs.map((e) => row(e.name)),
  );
  const neutral = parseManifest(Buffer.from(neutralJson, "utf8"), { expectedTarget: "linux-x64" });
  assert.equal(neutral.main, "@any/platform-compat-darwin-arm64");
  assert.ok(neutral.nonRuntime.some((e) => e.name === "@prismshadow/penguin-runtime-helper"));

  const basePkgs = [
    { role: "runtime", name: RUNTIME, version: "1.2.3", integrity: sri("rt") },
    { role: "host", name: "@prismshadow/penguin-host", version: "1.2.3", integrity: sri("host") },
    { role: "web", name: "@prismshadow/penguin-web", version: "1.2.3", integrity: sri("web") },
    { role: "plugin", name: APP_PKG, version: "1.2.3", integrity: sri("app") },
  ];
  const baseDoc = {
    schemaVersion: 1,
    version: "1.2.3",
    target: "linux-x64",
    main: APP_PKG,
    packages: basePkgs,
  };
  const parseWith = (extra, overrides = {}) =>
    parseManifest(
      Buffer.from(JSON.stringify({ ...baseDoc, packages: [...basePkgs, ...extra], ...overrides })),
    );
  const baseBytes = Buffer.from(`${JSON.stringify(baseDoc, null, 2)}\n`, "utf8");
  assert.throws(
    () => parseManifest(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), baseBytes])),
    /without BOM/,
  );
  assert.throws(
    () => parseManifest(Buffer.from("penguin-harness\t1\t1.2.3\tlinux-x64\n")),
    /not valid JSON/,
  );
  for (const main of [
    undefined,
    null,
    "./app.js",
    "@prismshadow/missing",
    RUNTIME,
    basePkgs[2].name,
  ]) {
    assert.throws(() => parseWith([], { main }), /main/);
  }
  const hmr = "@prismshadow/penguin-hmr";
  assert.throws(() => parseWith([{ ...basePkgs[3], name: hmr }], { main: hmr }), /penguin-hmr/);
  const libName = "@prismshadow/penguin-library-demo";
  assert.equal(
    parseWith([{ ...basePkgs[3], role: "library", name: libName }], { main: libName }).main,
    libName,
  );
  for (const badLib of [
    { role: "library", name: "@prismshadow/penguin-library-" },
    { role: "library", name: "@prismshadow/penguin-demo" },
    { role: "plugin", name: libName },
  ]) {
    assert.throws(() => parseWith([{ ...basePkgs[3], ...badLib }]), /library role/);
  }
  for (const target of ["universal", "darwin-universal", "linux-x64-extra"]) {
    assert.throws(() => parseWith([], { target }), /invalid manifest target/);
  }
  assert.throws(
    () =>
      parseManifest(
        Buffer.from(
          JSON.stringify({
            ...baseDoc,
            target: "darwin-arm64",
            packages: [
              { ...basePkgs[0], name: "@prismshadow/penguin-runtime-node-darwin-arm64" },
              { ...basePkgs[1], name: "@prismshadow/penguin-host-linux-x64" },
              basePkgs[2],
              basePkgs[3],
            ],
          }),
        ),
      ),
    /does not match target darwin-arm64/,
  );
  const badRt = { ...basePkgs[3], name: "@prismshadow/penguin-runtime-node-darwin-arm64" };
  assert.throws(() => parseWith([badRt]), /runtime package/);
});

it("stages pinned manifests via installer CLI, ESM, and install.sh", { skip: SKIP }, async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-runtime-test-"));
  const p = (...segs) => path.join(root, ...segs);
  let server;
  try {
    const rtTgz = await packFiles(p("src-r"), {
      "package/bin/node": `#!/bin/sh\nexec ${shQuote(process.execPath)} "$@"\n`,
      "package/package.json": `${JSON.stringify({
        name: RUNTIME,
        version: "1.2.3",
        os: ["linux"],
        cpu: ["x64"],
        penguin: {
          kind: "runtime",
          runtime: "node",
          executable: "bin/node",
          os: ["linux"],
          arch: ["x64"],
        },
      })}\n`,
    });
    const hostBase = {
      "penguin/bin/penguin": "#!/bin/sh\nprintf 'v1.2.3\\n'\n",
      "penguin/lib/package.json": JSON.stringify({ name: "penguin-host", version: "1.2.3" }),
      "penguin/lib/dist/penguin.js": "export {};\n",
      "penguin/package-manifest.json": `${JSON.stringify({ schemaVersion: 1, target: "linux-x64" })}\n`,
    };
    const hostTgz = await packFiles(p("src-h"), hostBase);
    const helperHostTgz = await packFiles(p("src-hh"), {
      ...hostBase,
      "penguin/lib/node_modules/@prismshadow/penguin-server/package.json":
        '{"name":"@prismshadow/penguin-server","type":"module"}\n',
      [CARRIED_MOD]:
        "export async function runCarriedImageCli([c, , d]) { console.error(`stub:${c}:${d}`); return 1; }\n",
    });
    const brokenHmrTgz = await packFiles(p("src-bh"), {
      "penguin/lib/dist/hmr/broken.txt": "bad\n",
    });
    const webTgz = await packFiles(p("src-w"), { "penguin/web/index.html": "<!doctype html>\n" });
    await fsp.mkdir(p("src-a", "package"), { recursive: true });
    await fsp.writeFile(
      p("src-a", "package", "package.json"),
      JSON.stringify({ name: APP_PKG, version: "1.2.3" }),
      "utf8",
    );
    await fsp.writeFile(p("src-a", "package", "app-entry.txt"), "plugin\n", "utf8");
    await fsp.symlink("app-entry.txt", p("src-a", "package", "app-link.txt"));
    await tar.c({ gzip: true, cwd: p("src-a"), file: p("app.tgz") }, ["package"]);
    const appTgz = await fsp.readFile(p("app.tgz"));

    const blobs = new Map();
    const putBlob = (bytes) => {
      const d = createHash("sha512").update(bytes).digest();
      const key = d.toString("base64url");
      blobs.set(key, bytes);
      return { key, integrity: `sha512-${d.toString("base64")}` };
    };
    const [rtBlob, hostBlob, webBlob, appBlob] = [rtTgz, hostTgz, webTgz, appTgz].map(putBlob);
    const pkg = (role, name, blob) => ({ role, name, version: "1.2.3", integrity: blob.integrity });
    const packages = [
      pkg("runtime", RUNTIME, rtBlob),
      pkg("host", "@prismshadow/penguin-host", hostBlob),
      pkg("web", "@prismshadow/penguin-web", webBlob),
      pkg("plugin", APP_PKG, appBlob),
    ];
    const manifestObj = {
      schemaVersion: 1,
      version: "1.2.3",
      target: "linux-x64",
      main: APP_PKG,
      packages,
    };
    const writeManifest = async (name, pkgs) => {
      const mf = p(`manifest-${name}.json`);
      await fsp.writeFile(mf, `${JSON.stringify({ ...manifestObj, packages: pkgs })}\n`);
      return mf;
    };
    const manifest = p("manifest.json");
    await fsp.writeFile(manifest, `${JSON.stringify(manifestObj, null, 2)}\n`, "utf8");
    const { installerPath: bootFile, scriptPath } = await packInstaller({
      outDir: p("installer"),
      manifestPath: manifest,
    });
    const helperHostPkg = { ...packages[1], integrity: putBlob(helperHostTgz).integrity };
    const plainPkgs = [packages[0], helperHostPkg, packages[2], packages[3]];
    const plainManifest = await writeManifest("plain", plainPkgs);
    const brokenHmrManifest = await writeManifest("broken-hmr", [
      ...plainPkgs,
      pkg("asset", "@prismshadow/penguin-hmr-assets", putBlob(brokenHmrTgz)),
    ]);

    let hits = 0;
    let redirectTargetHits = 0;
    let redirectAll = false;
    server = http.createServer((req, res) => {
      if (req.url === "/redirect-target") {
        redirectTargetHits += 1;
        return res.writeHead(200, { connection: "close" }).end("escaped");
      }
      if (redirectAll) {
        return res
          .writeHead(302, {
            location: `http://127.0.0.1:${server.address().port}/redirect-target`,
            connection: "close",
          })
          .end();
      }
      hits += 1;
      const body = req.url?.startsWith("/blob/v1/sha512:") ? blobs.get(req.url.slice(16)) : null;
      res.writeHead(body ? 200 : 404, { connection: "close" }).end(body ?? undefined);
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${server.address().port}`;

    const { stdout } = await runFile(
      process.execPath,
      [bootFile, manifest, url, p("s-cli"), p("cache"), "1.2.3", rtBlob.integrity],
      { env: {}, timeout: 30_000 },
    );
    assert.equal(stdout.trim(), "1.2.3");
    assert.equal(hits, 4);
    assert.ok((await fsp.lstat(p("s-cli", "penguin", "node", "bin", "node"))).isFile());
    await assert.rejects(fsp.lstat(p("s-cli", "penguin", "package-manifest.json")), /ENOENT/);

    const { bootstrap } = await import(pathToFileURL(bootFile).href);
    assert.deepEqual(await bootstrap(manifest, url, p("s-esm"), p("cache")), {
      version: "1.2.3",
      target: "linux-x64",
      main: APP_PKG,
      hostVersion: "1.2.3",
      penguinDir: p("s-esm", "penguin"),
    });
    assert.equal(hits, 4);
    await assert.rejects(bootstrap(manifest, url, p("s-esm"), p("cache")), /must be an empty/);
    await assert.rejects(
      bootstrap(manifest, url, p("s-pin"), p("cache"), {
        expectedRuntime: { version: "9.9.9", integrity: rtBlob.integrity },
      }),
      /does not match bootstrap runtime pin/,
    );
    await assert.rejects(fsp.lstat(p("s-pin")), /ENOENT/);

    const runSh = (name, opts = {}) =>
      runFile(
        "sh",
        [
          scriptPath,
          "--manifest",
          opts.manifest ?? manifest,
          "--registry",
          url,
          "--no-modify-path",
        ],
        {
          env: {
            PATH: process.env.PATH ?? "/usr/bin:/bin",
            HOME: p("empty-home"),
            PENGUIN_INSTALL_DIR: opts.installDir ?? p(`${name}-install`),
            PENGUIN_HOME: opts.home ?? p(`${name}-home`),
          },
          timeout: 30_000,
        },
      );
    const expectShFail = (name, re, opts) =>
      assert.rejects(runSh(name, opts), (err) => re.test(String(err?.stderr ?? "")));

    await runSh("ok");
    assert.ok((await fsp.lstat(p("ok-install", "bin", "penguin"))).isFile());
    const stagedLink = p("ok-install", ...APP_DIR.slice(8).split("/"), "app-link.txt");
    assert.ok((await fsp.lstat(stagedLink)).isSymbolicLink());
    assert.deepEqual(
      JSON.parse(await fsp.readFile(p("ok-install", "lib", ".install-identity.json"), "utf8")),
      {
        runtime: rtBlob.integrity,
        host: hostBlob.integrity,
        main: APP_PKG,
        web: webBlob.integrity,
        assets: {},
        plugins: { [APP_PKG]: appBlob.integrity },
      },
    );

    // Helper without lib/dist/hmr installs on pristine empty Home, refuses live/symlinked Homes, carried downgrade, or broken store.
    await runSh("plain-absent", { manifest: plainManifest });
    assert.ok((await fsp.lstat(p("plain-absent-install", "bin", "penguin"))).isFile());
    await assert.rejects(fsp.lstat(p("plain-absent-home")), /ENOENT/);
    await fsp.mkdir(p("pristine-home"), { recursive: true });
    await runSh("plain-empty", { manifest: plainManifest, home: p("pristine-home") });
    assert.deepEqual(await fsp.readdir(p("pristine-home")), []);

    await fsp.mkdir(p("busy-home"), { recursive: true });
    await fsp.writeFile(p("busy-home", "server.owner"), "live\n");
    await expectShFail("plain-busy", /non-empty or unsafe Home/, {
      manifest: plainManifest,
      home: p("busy-home"),
    });
    await assert.rejects(fsp.lstat(p("plain-busy-install", "bin")), /ENOENT/);
    await fsp.symlink(p("pristine-home"), p("linked-home"));
    await expectShFail("plain-link", /non-empty or unsafe Home/, {
      manifest: plainManifest,
      home: `${p("linked-home")}/`,
    });
    await fsp.mkdir(p("carried-install", "lib", "dist", "hmr"), { recursive: true });
    await expectShFail("plain-downgrade", /without lib\/dist\/hmr/, {
      manifest: plainManifest,
      installDir: p("carried-install"),
    });
    await expectShFail("broken-hmr", /stub:check:/, { manifest: brokenHmrManifest });
    await assert.rejects(fsp.lstat(p("broken-hmr-install", "bin")), /ENOENT/);

    redirectAll = true;
    await assert.rejects(
      bootstrap(manifest, url, p("s-redir"), p("c-redir")),
      /refused HTTP redirect/,
    );
    await expectShFail("redir", /refused HTTP redirect/);
    assert.equal(redirectTargetHits, 0);
    redirectAll = false;

    await fsp.mkdir(p("s-alias"), { recursive: true });
    await fsp.symlink(p("s-alias"), p("c-alias"));
    await assert.rejects(
      bootstrap(manifest, url, p("s-alias"), p("c-alias")),
      /physically disjoint/,
    );

    // Split role=library app plugin stages cleanly while host exclusively owns server code.
    const libPkg = "@prismshadow/penguin-library-setting";
    const appPluginsDir = `${SERVER_DIST}/app-plugins`;
    const libHostBlob = putBlob(
      await packFiles(p("src-lib-host"), {
        ...hostBase,
        [`${appPluginsDir}/package.json`]: JSON.stringify({ dependencies: { [libPkg]: "1.2.3" } }),
      }),
    );
    const libBlob = putBlob(
      await packFiles(p("src-lib"), {
        "package/package.json": JSON.stringify({
          name: libPkg,
          version: "1.2.3",
          type: "module",
          exports: { "./plugin": { import: "./dist/index.js" } },
        }),
        "package/dist/index.js": "export {};\n",
      }),
    );
    const libManifest = await writeManifest("split-lib", [
      packages[0],
      { ...packages[1], integrity: libHostBlob.integrity },
      packages[2],
      pkg("library", libPkg, libBlob),
      packages[3],
    ]);
    await bootstrap(libManifest, url, p("s-lib"), p("cache"));
    const stagedLib = p("s-lib", ...`${appPluginsDir}/${libPkg}/dist/index.js`.split("/"));
    assert.ok((await fsp.lstat(stagedLib)).isFile());

    // Role-subtree isolation: non-host archives cannot touch host launcher, server dist, or chunks.
    const stageRole = async (id, role, name, files) => {
      const blob = putBlob(await packFiles(p(`bad-${id}`), files));
      const idx = packages.findIndex((e) => e.role === role);
      const pkgs =
        idx >= 0
          ? packages.map((e, i) => (i === idx ? { ...e, integrity: blob.integrity } : e))
          : [...packages, pkg(role, name, blob)];
      return bootstrap(await writeManifest(id, pkgs), url, p(`s-${id}`), p("cache"));
    };
    for (const [id, role, name, rel, re] of [
      ["srv-idx", "plugin", APP_PKG, `${SERVER_DIST}/index.js`, /outside package\//],
      ["srv-chunk", "library", libPkg, `${SERVER_DIST}/boot-chunk.js`, /outside package\//],
      ["srv-carried", "asset", "@prismshadow/penguin-hmr-assets", CARRIED_MOD, /outside allowed roots/],
      ["web-entry", "web", "@prismshadow/penguin-web", "penguin/lib/dist/penguin.js", /outside allowed roots/],
      ["plug-bin", "plugin", APP_PKG, "penguin/bin/evil", /outside package\//],
    ]) {
      await assert.rejects(stageRole(id, role, name, { [rel]: "evil\n" }), re);
    }
    const bareHostFiles = { ...hostBase };
    delete bareHostFiles["penguin/lib/dist/penguin.js"];
    const bareHostBlob = putBlob(await packFiles(p("src-bare-host"), bareHostFiles));
    await assert.rejects(
      bootstrap(
        await writeManifest("missing-entry", [
          packages[0],
          { ...packages[1], integrity: bareHostBlob.integrity },
          packages[2],
          packages[3],
        ]),
        url,
        p("s-missing-entry"),
        p("cache"),
      ),
      /did not provide required regular file penguin\/lib\/dist\/penguin\.js/,
    );

    await fsp.mkdir(p("bad-chain", "package", "a", "b"), { recursive: true });
    await fsp.writeFile(
      p("bad-chain", "package", "package.json"),
      JSON.stringify({ name: APP_PKG, version: "1.2.3" }),
    );
    await fsp.symlink("../..", p("bad-chain", "package", "a", "b", "up"));
    await fsp.symlink("a/b/up/..", p("bad-chain", "package", "esc"));
    await tar.c({ gzip: true, cwd: p("bad-chain"), file: p("bad-chain.tgz") }, ["package"]);
    const chainBlob = putBlob(await fsp.readFile(p("bad-chain.tgz")));
    await assert.rejects(
      bootstrap(
        await writeManifest("chain", [
          packages[0],
          packages[1],
          packages[2],
          { ...packages[3], integrity: chainBlob.integrity },
        ]),
        url,
        p("s-chain"),
        p("cache"),
      ),
      { name: "PackageAdmissionError", message: /symlink enters disallowed target "\.\.\/\.\."$/ },
    );
    await assert.rejects(fsp.lstat(p("s-chain")), /ENOENT/);

    blobs.set(webBlob.key, hostTgz);
    await assert.rejects(bootstrap(manifest, url, p("s-bad"), p("c-bad")), /SHA-512 mismatch/);
    await assert.rejects(fsp.lstat(p("s-bad")), /ENOENT/);
    assert.deepEqual(
      (await fsp.readdir(p("c-bad"))).sort(),
      [`sha512-${hostBlob.key}.tgz`, `sha512-${rtBlob.key}.tgz`].sort(),
    );
    blobs.set(rtBlob.key, rtTgz.subarray(0, Math.min(4096, Math.floor(rtTgz.length / 2))));
    hits = 0;
    await assert.rejects(bootstrap(manifest, url, p("s-trunc"), p("c-trunc")), /SHA-512 mismatch/);
    assert.equal(hits, 1);
    await assert.rejects(fsp.lstat(p("s-trunc")), /ENOENT/);
    assert.deepEqual(await fsp.readdir(p("c-trunc")), []);
    await expectShFail("bad", /SHA-512 checksum mismatch/);
    assert.equal(hits, 2);
    await assert.rejects(fsp.lstat(p("bad-home")), /ENOENT/);
    await assert.rejects(fsp.lstat(p("bad-install", "bin")), /ENOENT/);
    await assert.rejects(fsp.lstat(p("bad-install", "node")), /ENOENT/);
    assert.deepEqual(await fsp.readdir(p("bad-install", ".cache", "blobs")).catch(() => []), []);
  } finally {
    if (server) await new Promise((r) => server.close(r));
    await fsp.rm(root, { recursive: true, force: true });
  }
});
