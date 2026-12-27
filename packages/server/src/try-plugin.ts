/** Child of "penguin plugin try". The CLI owns and removes the temporary Home. */
import path from "node:path";
import { packageEntry, readLibraryPackage, readPackageJson } from "@prismshadow/penguin-core";
import { HotResources } from "@prismshadow/penguin-hmr";
import { installedPackageDir, pluginsPrefix } from "@prismshadow/penguin-library-plugin/install";
import { loadRootPluginHost } from "@prismshadow/penguin-library-plugin/loader";
import { NpmPluginPackages } from "@prismshadow/penguin-library-plugin/packages";
import { vetPluginDirectory } from "@prismshadow/penguin-library-plugin/vet";
import {
  buildPluginWebState,
  resolvePluginBrowserEntry,
} from "@prismshadow/penguin-library-plugin/web-compile";
import { resolveServerConfig } from "./config.js";
import { ensurePluginPlatformPorts } from "./plugin/platform-ports.js";

async function tryPlugin(file: string, unpacked: string): Promise<void> {
  const root = path.dirname(unpacked);
  const { name, version } = readPackageJson(unpacked).manifest;
  // Install the author's bytes, not a repack or a link into their checkout.
  await new NpmPluginPackages().installTarball(root, file, name);
  const dir = installedPackageDir(pluginsPrefix(root), name);
  const resolved = packageEntry(dir);
  const entry = resolved ? path.relative(dir, resolved) : "package.json";
  const admitted = vetPluginDirectory(dir);
  if (!admitted.ok) throw new Error(`${entry}: ${admitted.reason}`);
  if (admitted.library) readLibraryPackage(dir);
  const entries: string[] = [];
  if (admitted.modules) {
    ensurePluginPlatformPorts();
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
  if (!admitted.library && !admitted.modules) {
    throw new Error("Missing ifaces.json or no plugin contributions");
  }
  if (admitted.library) entries.push("ifaces.json");
  console.log(`${name}@${version}: ${entries.join(", ")}`);
}

tryPlugin(process.argv[2]!, process.argv[3]!).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
