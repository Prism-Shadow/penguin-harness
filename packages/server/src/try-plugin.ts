/** Child of "penguin plugin try". The CLI owns and removes the temporary Home. */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { packageEntry, readLibraryPackage, parsePackageJson } from "@prismshadow/penguin-core";
import { HotResources } from "@prismshadow/penguin-hmr";
import { installedPackageDir, pluginsPrefix } from "@prismshadow/penguin-library-plugin/install";
import { loadRootPluginHost } from "@prismshadow/penguin-library-plugin/loader";
import { NpmPluginPackages } from "@prismshadow/penguin-library-plugin/packages";
import { readTarballPackageJson } from "@prismshadow/penguin-library-plugin/tarball";
import { vetPluginDirectory } from "@prismshadow/penguin-library-plugin/vet";
import {
  buildPluginWebState,
  resolvePluginBrowserEntry,
} from "@prismshadow/penguin-library-plugin/web-compile";
import { resolveServerConfig } from "./config.js";
import { registerPlatformHostSharedModules } from "./hmr/host-shared.js";
import { ensurePluginPlatformPorts } from "./plugin/platform-ports.js";

const root = process.cwd();
const report = path.join(root, "result.txt");

async function tryPlugin(file: string): Promise<void> {
  const text = await readTarballPackageJson(file);
  if (!text) throw new Error("Missing package.json");
  const { name } = parsePackageJson(JSON.parse(text), file).manifest;
  // Before installation, any visible dependency tree belongs to the surrounding machine.
  const fromHome = createRequire(path.join(root, "package.json"));
  const paths = fromHome.resolve.paths(`${name}/package.json`) ?? [];
  const outside = paths.find(fs.existsSync);
  if (outside) throw new Error(`Use a temporary directory outside the reach of ${outside}`);
  // Install the author's bytes, not a repack or a link into their checkout.
  const { version } = await new NpmPluginPackages().installTarball(root, file, name);
  const dir = installedPackageDir(pluginsPrefix(root), name);
  const resolved = packageEntry(dir);
  const entry = resolved ? path.relative(dir, resolved) : "package.json";
  const admitted = vetPluginDirectory(dir);
  if (!admitted.ok) throw new Error(`${entry}: ${admitted.reason}`);
  if (admitted.library) readLibraryPackage(dir);
  const entries: string[] = [];
  if (admitted.modules) {
    ensurePluginPlatformPorts();
    registerPlatformHostSharedModules();
    const host = await loadRootPluginHost(new HotResources(), root, [name], null);
    const failure = host.skipped().get(name);
    if (failure !== undefined) throw new Error(`${entry}: ${failure}`);
    entries.push(entry);

    const browser = resolvePluginBrowserEntry(dir);
    if (browser) {
      const { manifest } = await buildPluginWebState(
        host,
        { kind: "dir", dir: resolveServerConfig().webDist },
        path.join(root, "web-cache"),
      );
      const error = manifest.unsatisfied[0]?.error;
      if (error) throw new Error(`${browser}: ${error}`);
      if (!manifest.modules.length) {
        throw new Error(`${browser}: missing host Web types or import map (PENGUIN_WEB_DIST)`);
      }
      entries.push(browser);
    }
  }
  if (admitted.library) entries.push("ifaces.json");
  if (!entries.length) entries.push("package.json (no runtime modules)");
  fs.writeFileSync(report, `${name}@${version}: ${entries.join(", ")}\n`);
}

// Imports may leave watchers open. Only this disposable process owns them.
tryPlugin(process.argv[2]!).then(
  () => process.exit(0),
  (err: unknown) => {
    fs.writeFileSync(report, err instanceof Error ? err.message : String(err));
    process.exit(1);
  },
);
