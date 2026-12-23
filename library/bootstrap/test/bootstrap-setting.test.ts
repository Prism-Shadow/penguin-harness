/**
 * Direct `library/bootstrap` integration test using the unchanged stock `npm pack` of Setting
 * (`library/setting`, preserving its domain `main` and `dependencies`), proving admission by
 * root entry (`exports["."]` / `main`) dependency closure, refusal of unresolved/dynamic/broken closures, and preservation
 * of whole-package admission for ordinary installs.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as tar from "tar";
import { describe, expect, it } from "vitest";
import { libraryPluginPackages } from "../../../scripts/lib/app-plugins.mjs";
import { bootstrap } from "../src/index.js";
import { installPackageTarballToDirectory } from "../src/tarball.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SETTING_NAME = "@prismshadow/penguin-library-setting";
const APP_PLUGINS_REL = "penguin/lib/node_modules/@prismshadow/penguin-server/dist/app-plugins";
const SKIP = process.platform !== "linux" || process.arch !== "x64";

async function packDir(cwd: string, top: string, outFile: string): Promise<Buffer> {
  await tar.c({ gzip: true, cwd, file: outFile }, [top]);
  return fsp.readFile(outFile);
}

async function writeTree(root: string, files: Record<string, string>, execPaths: string[] = []) {
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split("/"));
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, body, "utf8");
    if (execPaths.includes(rel)) await fsp.chmod(abs, 0o755);
  }
}

describe.skipIf(SKIP)("bootstrap with stock Setting and root-entry closure", () => {
  it("installs unchanged stock npm pack Setting by root-entry closure and rejects unresolved entries", async () => {
    const setting = libraryPluginPackages(REPO_ROOT).find((pkg) => pkg.name === SETTING_NAME);
    expect(setting).toBeDefined();

    // Ensure the real Setting root entry bundle and ifaces.json exist in library/setting.
    if (
      !fs.existsSync(path.join(setting!.dir, setting!.entry ?? "dist/index.js")) ||
      !fs.existsSync(path.join(setting!.dir, "ifaces.json"))
    ) {
      execFileSync("pnpm", ["--dir", setting!.dir, "build"], { stdio: "inherit" });
    }

    const work = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-bootstrap-setting-"));
    const p = (...segs: string[]) => path.join(work, ...segs);
    let server: http.Server | undefined;
    try {
      // Unchanged stock `npm pack` directly on library/setting (preserves domain main + dependencies).
      const packOut = p("pack-out");
      await fsp.mkdir(packOut, { recursive: true });
      const packedName = execFileSync("npm", ["pack", "--offline", "--pack-destination", packOut], {
        cwd: setting!.dir,
        encoding: "utf8",
      })
        .trim()
        .split(/\r?\n/)
        .at(-1)!;
      const stockTgzPath = path.join(packOut, packedName);
      const settingTgz = await fsp.readFile(stockTgzPath);

      const rtName = "@prismshadow/penguin-runtime-node-linux-x64";
      await writeTree(
        p("src-rt"),
        {
          "package/bin/node": `#!/bin/sh\nexec "${process.execPath}" "$@"\n`,
          "package/package.json": JSON.stringify({
            name: rtName,
            version: setting!.version,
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
        },
        ["package/bin/node"],
      );
      const rtTgz = await packDir(p("src-rt"), "package", p("rt.tgz"));

      const containerPkgJson = JSON.stringify({
        private: true,
        dependencies: { [SETTING_NAME]: setting!.version },
      });
      await writeTree(
        p("src-host"),
        {
          "penguin/bin/penguin": "#!/bin/sh\nexit 0\n",
          "penguin/lib/package.json": JSON.stringify({
            name: "penguin-host",
            version: setting!.version,
          }),
          "penguin/lib/dist/penguin.js": "export {};\n",
          [`${APP_PLUGINS_REL}/package.json`]: containerPkgJson,
        },
        ["penguin/bin/penguin"],
      );
      const hostTgz = await packDir(p("src-host"), "penguin", p("host.tgz"));

      await writeTree(p("src-web"), { "penguin/web/index.html": "<!doctype html>\n" });
      const webTgz = await packDir(p("src-web"), "penguin", p("web.tgz"));

      const blobs = new Map<string, Buffer>();
      const putBlob = (bytes: Buffer) => {
        const digest = createHash("sha512").update(bytes).digest();
        const key = digest.toString("base64url");
        blobs.set(key, bytes);
        return { key, integrity: `sha512-${digest.toString("base64")}` };
      };
      const rtBlob = putBlob(rtTgz);
      const hostBlob = putBlob(hostTgz);
      const webBlob = putBlob(webTgz);
      const settingBlob = putBlob(settingTgz);

      server = http.createServer((req, res) => {
        const m = /^\/blob\/v1\/sha512:([A-Za-z0-9_-]+)$/.exec(req.url ?? "");
        const body = m ? blobs.get(m[1]!) : undefined;
        if (!body) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { "content-type": "application/octet-stream" }).end(body);
      });
      await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
      const { port } = server.address() as { port: number };
      const registryUrl = `http://127.0.0.1:${port}`;

      const hostName = "@prismshadow/penguin-host";
      const writeManifest = async (
        id: string,
        libBlob: { integrity: string },
        mainPkg = hostName,
      ) => {
        const file = p(`manifest-${id}.json`);
        const v = setting!.version;
        const doc = {
          schemaVersion: 1,
          version: v,
          target: "linux-x64",
          main: mainPkg,
          packages: [
            { role: "runtime", name: rtName, version: v, integrity: rtBlob.integrity },
            {
              role: "host",
              name: hostName,
              version: v,
              integrity: hostBlob.integrity,
            },
            {
              role: "web",
              name: "@prismshadow/penguin-web",
              version: v,
              integrity: webBlob.integrity,
            },
            { role: "library", name: SETTING_NAME, version: v, integrity: libBlob.integrity },
          ],
        };
        await fsp.writeFile(file, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
        return file;
      };

      // 1. Unchanged stock npm pack Setting installs cleanly via bootstrap() without repacking,
      //    preserving domain main and dependencies, and its staged root entry imports cleanly.
      const okManifest = await writeManifest("ok", settingBlob);
      const result = await bootstrap(okManifest, registryUrl, p("stage-ok"), p("cache"));
      expect(result.main).toBe(hostName);
      const okIdentity = JSON.parse(
        await fsp.readFile(p("stage-ok", "penguin", "lib", ".install-identity.json"), "utf8"),
      ) as { main?: string; mainIntegrity?: string };
      expect(okIdentity.main).toBe(hostName);
      expect(okIdentity.mainIntegrity).toBeUndefined();

      // Naming stock Setting (which exports a Plugin, not a standalone hotPlatform bundle) as
      // manifest.main must fail statically before staging commits.
      const settingMainManifest = await writeManifest("setting-as-main", settingBlob, SETTING_NAME);
      await expect(
        bootstrap(settingMainManifest, registryUrl, p("stage-setting-main"), p("cache")),
      ).rejects.toThrow(/does not export 'hotPlatform'/);
      await expect(fsp.lstat(p("stage-setting-main"))).rejects.toThrow(/ENOENT/);
      const stagedAppRoot = p("stage-ok", ...APP_PLUGINS_REL.split("/"));
      const stagedSettingDir = path.join(stagedAppRoot, ...SETTING_NAME.split("/"));
      const stagedPkg = JSON.parse(
        await fsp.readFile(path.join(stagedSettingDir, "package.json"), "utf8"),
      ) as {
        main?: string;
        exports?: Record<string, unknown>;
        dependencies?: Record<string, string>;
      };
      expect(stagedPkg.main).toBe("./dist/index.js");
      expect(stagedPkg.exports?.["./plugin"]).toBeUndefined();
      expect(stagedPkg.exports?.["."]).toEqual({
        types: "./dist/index.d.ts",
        import: "./dist/index.js",
      });
      expect(stagedPkg.dependencies?.hono).toBeDefined();
      expect(await fsp.readFile(path.join(stagedSettingDir, "dist", "index.js"))).toEqual(
        await fsp.readFile(path.join(setting!.dir, "dist", "index.js")),
      );
      expect(await fsp.readFile(path.join(stagedSettingDir, "ifaces.json"))).toEqual(
        await fsp.readFile(path.join(setting!.dir, "ifaces.json")),
      );
      const imported = (await import(
        pathToFileURL(path.join(stagedSettingDir, "dist", "index.js")).href
      )) as { default?: { modules?: unknown[] }; Settings?: unknown; UiPrefsStore?: unknown };
      expect(Array.isArray(imported.default?.modules)).toBe(true);
      expect((imported.default?.modules ?? []).length).toBeGreaterThan(0);
      expect(typeof imported.Settings).toBe("function");
      expect(typeof imported.UiPrefsStore).toBe("function");

      // 2. Ordinary direct install (default admissionMode: "package") still refuses the exact same
      //    stock tarball because of its whole-package dependencies.
      await expect(
        installPackageTarballToDirectory(stockTgzPath, p("direct-pkg"), SETTING_NAME, {
          expectedVersion: setting!.version,
        }),
      ).rejects.toThrow(/needs npm to install: it depends on/);

      // 3. Packages whose root entry has unresolved direct/transitive/dynamic imports or
      //    invalid exports or install scripts are refused without silent fallback.
      const v = setting!.version;
      const basePluginPkg = (extra: Record<string, unknown> = {}) =>
        JSON.stringify({
          name: SETTING_NAME,
          version: v,
          type: "module",
          main: "./dist/index.js",
          exports: { ".": { import: "./dist/index.js" } },
          dependencies: { hono: "^4.0.0" },
          ...extra,
        });

      for (const [id, files, pattern] of [
        [
          "unresolved-direct",
          {
            "package/package.json": basePluginPkg(),
            "package/dist/index.js": 'import { Hono } from "hono"; export default { Hono };\n',
          },
          /unresolved external dependency "hono"/,
        ],
        [
          "unresolved-transitive",
          {
            "package/package.json": basePluginPkg(),
            "package/dist/index.js": 'export { x } from "./chunk.js";\n',
            "package/dist/chunk.js": 'import "@prismshadow/penguin-core"; export const x = 1;\n',
          },
          /unresolved external dependency "@prismshadow\/penguin-core"/,
        ],
        [
          "cjs-plugin-entry",
          {
            "package/package.json": basePluginPkg({
              exports: { ".": "./dist/index.cjs" },
            }),
            "package/dist/index.cjs": 'const h = require("hono"); module.exports = { h };\n',
          },
          /must be an ES module/,
        ],
        [
          "non-module-js-entry",
          {
            "package/package.json": basePluginPkg({ type: "commonjs" }),
            "package/dist/index.js": 'const h = require("hono"); module.exports = { h };\n',
          },
          /must be an ES module/,
        ],
        [
          "missing-entry",
          {
            "package/package.json": basePluginPkg(),
            "package/dist/other.js": "export default { modules: [] };\n",
          },
          /root entry "\.\/dist\/index\.js" is missing/,
        ],
        [
          "bad-export-target",
          {
            "package/package.json": basePluginPkg({ exports: { ".": "../escape.js" } }),
            "package/dist/index.js": "export default { modules: [] };\n",
          },
          /invalid root entry/,
        ],
        [
          "subpath-only-no-root",
          {
            "package/package.json": basePluginPkg({ exports: { "./sub": "./dist/sub.js" } }),
            "package/dist/sub.js": "export default { modules: [] };\n",
          },
          /invalid root entry/,
        ],
        [
          "postinstall-script",
          {
            "package/package.json": basePluginPkg({ scripts: { postinstall: "echo pwn" } }),
            "package/dist/index.js": 'import path from "node:path"; export default { path };\n',
          },
          /needs npm to install: it has install scripts \(postinstall\)/,
        ],
        [
          "mismatch-version",
          {
            "package/package.json": basePluginPkg({ version: "9.9.9" }),
            "package/dist/index.js": "export default { modules: [] };\n",
          },
          /not the .* that was asked for/,
        ],
      ] as const) {
        await writeTree(p(`src-${id}`), files);
        const blob = putBlob(await packDir(p(`src-${id}`), "package", p(`${id}.tgz`)));
        await expect(
          bootstrap(await writeManifest(id, blob), registryUrl, p(`stage-${id}`), p("cache")),
        ).rejects.toThrow(pattern);
      }

      // 4. Multi-file relative ESM closure and runtime createRequire/dynamic import (e.g.
      //    host-provided native assets like node-pty or optional ws addons) pass static checks.
      await writeTree(p("src-multi"), {
        "package/package.json": basePluginPkg(),
        "package/dist/index.js":
          'import { createRequire } from "node:module";\n' +
          'import { tag } from "./helper.js";\n' +
          "export const loadAsset = (dir, name) => createRequire(dir)(name);\n" +
          "export const lazy = (m) => import(m);\n" +
          "export default { modules: [], tag };\n",
        "package/dist/helper.js": 'import path from "node:path"; export const tag = path.sep;\n',
      });
      const multiBlob = putBlob(await packDir(p("src-multi"), "package", p("multi.tgz")));
      await expect(
        bootstrap(
          await writeManifest("multi", multiBlob),
          registryUrl,
          p("stage-multi"),
          p("cache"),
        ),
      ).resolves.toMatchObject({ main: hostName });

      // 5. A body-bearing host embedding an app-plugin directory collides with role=library blobs.
      await writeTree(
        p("src-host-with-body"),
        {
          "penguin/bin/penguin": "#!/bin/sh\nexit 0\n",
          "penguin/lib/package.json": JSON.stringify({
            name: "penguin-host",
            version: v,
          }),
          "penguin/lib/dist/penguin.js": "export {};\n",
          [`${APP_PLUGINS_REL}/package.json`]: containerPkgJson,
          [`${APP_PLUGINS_REL}/${SETTING_NAME}/package.json`]: JSON.stringify({
            name: SETTING_NAME,
            version: v,
          }),
          [`${APP_PLUGINS_REL}/${SETTING_NAME}/dist/index.js`]: "export default {};\n",
        },
        ["penguin/bin/penguin"],
      );
      const bodyHostBlob = putBlob(
        await packDir(p("src-host-with-body"), "penguin", p("host-with-body.tgz")),
      );
      const collidingManifest = p("manifest-body-host.json");
      await fsp.writeFile(
        collidingManifest,
        `${JSON.stringify(
          {
            schemaVersion: 1,
            version: v,
            target: "linux-x64",
            main: hostName,
            packages: [
              { role: "runtime", name: rtName, version: v, integrity: rtBlob.integrity },
              {
                role: "host",
                name: "@prismshadow/penguin-host",
                version: v,
                integrity: bodyHostBlob.integrity,
              },
              {
                role: "web",
                name: "@prismshadow/penguin-web",
                version: v,
                integrity: webBlob.integrity,
              },
              { role: "library", name: SETTING_NAME, version: v, integrity: settingBlob.integrity },
            ],
          },
          null,
          2,
        )}\n`,
        "utf8",
      );
      await expect(
        bootstrap(collidingManifest, registryUrl, p("stage-body-host"), p("cache")),
      ).rejects.toThrow(
        /tarball collision: penguin\/.*app-plugins\/@prismshadow\/penguin-library-setting already exists/,
      );

      // 6. Ordinary manifest role=plugin packages install via standard "package" admission into
      //    penguin/lib/plugins/node_modules/<name> (writing penguin/lib/plugins/package.json),
      //    and NEVER get entry-closure dependency bypass.
      const okPluginName = "@example/zero-dep-plugin";
      await writeTree(p("src-ok-plugin"), {
        "package/package.json": JSON.stringify({
          name: okPluginName,
          version: v,
          type: "module",
          main: "./dist/index.js",
        }),
        "package/dist/index.js": "export default { modules: [] };\n",
      });
      const okPluginBlob = putBlob(
        await packDir(p("src-ok-plugin"), "package", p("ok-plugin.tgz")),
      );
      const withPluginManifest = p("manifest-with-plugin.json");
      await fsp.writeFile(
        withPluginManifest,
        `${JSON.stringify(
          {
            schemaVersion: 1,
            version: v,
            target: "linux-x64",
            main: hostName,
            packages: [
              { role: "runtime", name: rtName, version: v, integrity: rtBlob.integrity },
              {
                role: "host",
                name: "@prismshadow/penguin-host",
                version: v,
                integrity: hostBlob.integrity,
              },
              {
                role: "web",
                name: "@prismshadow/penguin-web",
                version: v,
                integrity: webBlob.integrity,
              },
              { role: "library", name: SETTING_NAME, version: v, integrity: settingBlob.integrity },
              { role: "plugin", name: okPluginName, version: v, integrity: okPluginBlob.integrity },
            ],
          },
          null,
          2,
        )}\n`,
        "utf8",
      );
      const stagedWithPlugin = await bootstrap(
        withPluginManifest,
        registryUrl,
        p("stage-with-plugin"),
        p("cache"),
      );
      const pluginsRoot = path.join(stagedWithPlugin.penguinDir, "lib", "plugins");
      const pluginsPrefixPkg = JSON.parse(
        await fsp.readFile(path.join(pluginsRoot, "package.json"), "utf8"),
      ) as { name?: string; dependencies?: Record<string, string> };
      expect(pluginsPrefixPkg.name).toBe("penguin-builtin-plugins");
      expect(pluginsPrefixPkg.dependencies).toEqual({ [okPluginName]: v });
      expect(
        fs.existsSync(
          path.join(pluginsRoot, "node_modules", ...okPluginName.split("/"), "dist", "index.js"),
        ),
      ).toBe(true);

      const depPluginName = "@example/ordinary-dep-plugin";
      await writeTree(p("src-dep-plugin"), {
        "package/package.json": JSON.stringify({
          name: depPluginName,
          version: v,
          type: "module",
          main: "./dist/index.js",
          exports: {
            ".": { import: "./dist/index.js" },
            "./plugin": { import: "./dist/plugin.js" },
          },
          dependencies: { hono: "^4.0.0" },
        }),
        "package/dist/index.js": 'import { Hono } from "hono"; export default { Hono };\n',
        "package/dist/plugin.js": 'import path from "node:path"; export default { path };\n',
      });
      const depPluginBlob = putBlob(
        await packDir(p("src-dep-plugin"), "package", p("dep-plugin.tgz")),
      );
      const depPluginManifest = p("manifest-dep-plugin.json");
      await fsp.writeFile(
        depPluginManifest,
        `${JSON.stringify(
          {
            schemaVersion: 1,
            version: v,
            target: "linux-x64",
            main: hostName,
            packages: [
              { role: "runtime", name: rtName, version: v, integrity: rtBlob.integrity },
              {
                role: "host",
                name: "@prismshadow/penguin-host",
                version: v,
                integrity: hostBlob.integrity,
              },
              {
                role: "web",
                name: "@prismshadow/penguin-web",
                version: v,
                integrity: webBlob.integrity,
              },
              { role: "library", name: SETTING_NAME, version: v, integrity: settingBlob.integrity },
              {
                role: "plugin",
                name: depPluginName,
                version: v,
                integrity: depPluginBlob.integrity,
              },
            ],
          },
          null,
          2,
        )}\n`,
        "utf8",
      );
      await expect(
        bootstrap(depPluginManifest, registryUrl, p("stage-dep-plugin"), p("cache")),
      ).rejects.toThrow(/needs npm to install: it depends on hono/);
    } finally {
      if (server) await new Promise<void>((r) => server!.close(() => r()));
      await fsp.rm(work, { recursive: true, force: true });
    }
  });
});
