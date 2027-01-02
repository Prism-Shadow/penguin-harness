import { OFFICIAL_REGISTRY } from "./direct-install.js";
import { currentNpmRegistry, type NpmRun } from "./install.js";
import { isInstallCancelled } from "./install-cancel.js";
import { MIRRORED_CONNECT_MS } from "./mirror-fetch.js";
import { indexMirrorRules } from "./mirror-settings.js";
import { pluginProxyMirrors } from "./registry.js";

/** Resolve npm's effective registry only after an outage. Healthy installs
 * keep their single view and install. Never forward a private package name. */
export function npmFallback(
  spec: string,
  run: NpmRun,
): ((prefix: string, failedRegistry?: string) => Promise<string | undefined>) | undefined {
  const primary = currentNpmRegistry();
  if (primary !== null && !official(primary)) return undefined;
  const [mirror] = pluginProxyMirrors(`${OFFICIAL_REGISTRY}/-/ping`, indexMirrorRules());
  if (mirror === undefined) return undefined;
  return async (prefix, failedRegistry) => {
    if (failedRegistry !== undefined && !official(failedRegistry)) return undefined;
    // A scope override wins even over --registry. Ask npm for just those two keys.
    const key = spec.startsWith("@") ? `${spec.split("/")[0]}:registry` : undefined;
    let config: string;
    try {
      config = (
        await run(
          prefix,
          ["config", "get", "registry", ...(key ? [key] : [])],
          prefix,
          MIRRORED_CONNECT_MS,
        )
      ).trim();
    } catch (err) {
      if (isInstallCancelled(err)) throw err;
      return undefined;
    }
    if (key) {
      const lines = config.split(/\r?\n/);
      if (!lines.includes(`${key}=undefined`)) return undefined;
      config = lines.find((line) => line.startsWith("registry="))?.slice("registry=".length) ?? "";
    }
    return official(config) ? new URL(mirror).origin : undefined;
  };
}

function official(registry: string): boolean {
  return registry.replace(/\/+$/, "") === OFFICIAL_REGISTRY;
}
