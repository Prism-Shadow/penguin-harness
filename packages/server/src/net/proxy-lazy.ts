/**
 * Zero-undici facade over `./proxy.js` for the server boot hot path.
 *
 * Importing `undici` eagerly costs ~45ms on startup even when no proxy environment variables
 * (`HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY`) and no persisted admin proxy URL are configured.
 * In that default state Node 24's built-in global dispatcher already makes direct connections,
 * identical to `LocalFirstDispatcher(Agent, EnvHttpProxyAgent({ noProxy }))` with empty env.
 *
 * The moment any proxy env var is present or persisted/updated admin settings enable an explicit
 * `proxyUrl` or disable `proxyForApp`, `./proxy.js` (and `undici`) is dynamically imported and
 * installed on the process-global dispatcher.
 */
import type { ProxySettings } from "./proxy.js";

const PROXY_ENV_KEYS = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
] as const;

const ACCEPTED_PROXY_SCHEMES = new Set(["http:", "https:", "socks:", "socks5:"]);

export function hasProxyEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return PROXY_ENV_KEYS.some((k) => {
    const v = env[k];
    return typeof v === "string" && v.trim() !== "";
  });
}

/**
 * Pure URL normalizer matching `./proxy.js`'s `normalizeProxyUrl` without instantiating an
 * undici `ProxyAgent` at module load time.
 */
export function normalizeProxyUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `http://${trimmed}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.hostname === "" || !ACCEPTED_PROXY_SCHEMES.has(url.protocol)) return null;
  return url.pathname === "/" && url.search === "" && url.hash === ""
    ? url.href.slice(0, -1)
    : url.href;
}

let proxyMod: typeof import("./proxy.js") | null = null;
let proxyModPromise: Promise<typeof import("./proxy.js")> | null = null;
let installed = false;
let current: ProxySettings = { proxyForApp: true, proxyUrl: null };

function loadProxyModule(): Promise<typeof import("./proxy.js")> {
  return (proxyModPromise ??= import("./proxy.js").then((mod) => {
    proxyMod = mod;
    if (installed) mod.installGlobalProxyDispatcher();
    mod.applyProxySettings(current);
    return mod;
  }));
}

function needsCustomDispatcher(settings: ProxySettings): boolean {
  return !settings.proxyForApp || settings.proxyUrl !== null || hasProxyEnv();
}

export async function installGlobalProxyDispatcherLazy(): Promise<void> {
  installed = true;
  if (proxyMod !== null) {
    proxyMod.installGlobalProxyDispatcher();
    return;
  }
  if (needsCustomDispatcher(current)) {
    await loadProxyModule();
  }
}

export async function applyProxySettingsAsync(settings: ProxySettings): Promise<void> {
  current = { proxyForApp: settings.proxyForApp, proxyUrl: settings.proxyUrl };
  if (proxyMod !== null) {
    proxyMod.applyProxySettings(current);
    return;
  }
  if (installed && needsCustomDispatcher(current)) {
    await loadProxyModule();
  }
}

export function applyProxySettingsLazy(settings: ProxySettings): void {
  current = { proxyForApp: settings.proxyForApp, proxyUrl: settings.proxyUrl };
  if (proxyMod !== null) {
    proxyMod.applyProxySettings(current);
    return;
  }
  if (installed && needsCustomDispatcher(current)) {
    void loadProxyModule();
  }
}
