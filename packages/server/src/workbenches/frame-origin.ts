import { getDomain } from "tldts";
import { resolvePreviewTarget } from "@prismshadow/penguin-library-platform/preview-token";
import type { Config } from "../hmr/capabilities.js";

type Binding = Pick<Config, "host" | "port" | "previewOrigin">;

// The HTML preview site runs user documents. Never put a workbench on that
// origin, even under a different path. Only these subdomains serve frame assets.
export function isFrameHost(host: string, preview: string | null): boolean {
  return (
    host.startsWith("wb-") &&
    (host.endsWith(".localhost") || (!!preview && host.endsWith("." + new URL(preview).hostname)))
  );
}

export function frameOrigin(app: URL, partition: string, config: Binding): string | null {
  const label = "wb-" + partition;
  const preview = resolvePreviewTarget(app.href, undefined, config.previewOrigin, config);
  if (!preview) return null;
  const target = new URL(preview.origin);
  if (!config.previewOrigin) {
    // HTML owns the loopback counterpart; Workbench needs a separate site per partition.
    if (app.hostname !== "localhost") return null;
    target.hostname = label + ".localhost";
    return target.origin;
  }
  const site = (url: URL) => getDomain(url.hostname, { allowPrivateDomains: true }) ?? url.hostname;
  if (target.protocol !== "https:" || site(target) === site(app)) return null;
  target.hostname = label + "." + target.hostname;
  return isFrameHost(target.hostname, config.previewOrigin) ? target.origin : null;
}
