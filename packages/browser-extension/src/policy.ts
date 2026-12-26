/**
 * What the extension refuses on its own, whatever a server asks. The server applies the same
 * rules first (its `browserUrl` check and raw-CDP deny list); these hold even against a server
 * that does not, so a paired server can never reach the user's cookies, files or other tabs
 * through this extension.
 */

/** Pages Chrome does not let an extension debug, or that the agent must never touch. */
const RESTRICTED_SCHEMES = new Set([
  "chrome:",
  "chrome-extension:",
  "chrome-untrusted:",
  "chrome-search:",
  "devtools:",
  "edge:",
  "view-source:",
  "file:",
]);

const WEB_STORE_HOSTS = new Set(["chromewebstore.google.com"]);

/** True for a URL whose page the extension must not attach to. An empty URL is not restricted. */
export function isRestrictedUrl(url: string | undefined): boolean {
  if (url === undefined || url === "") return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return true;
  }
  if (RESTRICTED_SCHEMES.has(parsed.protocol)) return true;
  if (WEB_STORE_HOSTS.has(parsed.hostname)) return true;
  return parsed.hostname === "chrome.google.com" && parsed.pathname.startsWith("/webstore");
}

/** Where `open-tab` and `Page.navigate` may go: the web and a blank page, nothing local. */
export function isNavigableUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  if (url === "about:blank") return true;
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * CDP domains and methods never relayed: the browser-wide ones (targets, the browser, storage,
 * request interception), the cookie store and the browser cache, and a fetch that answers with
 * the response's headers, as in the server's deny list; plus those that would read or write the
 * user's disk (a file input fed from local paths, files dropped on the page, downloads to a
 * chosen directory) or switch off certificate checks.
 */
const REFUSED_DOMAINS = new Set([
  "Target",
  "Browser",
  "Storage",
  "Fetch",
  "Extensions",
  "Tethering",
  "Security",
]);

const REFUSED_METHODS = new Set([
  "Network.getAllCookies",
  "Network.getCookies",
  "Network.setCookie",
  "Network.setCookies",
  "Network.deleteCookies",
  "Network.clearBrowserCookies",
  "Network.clearBrowserCache",
  "Network.setRequestInterception",
  "Network.loadNetworkResource",
  "DOM.setFileInputFiles",
  "Page.setDownloadBehavior",
]);

export function isRefusedCdpMethod(method: string, params?: Record<string, unknown>): boolean {
  const domain = method.split(".", 1)[0] ?? "";
  return (
    REFUSED_DOMAINS.has(domain) ||
    REFUSED_METHODS.has(method) ||
    (method === "Input.dispatchDragEvent" && dropsFiles(params))
  );
}

/** A drag whose data names any file: what the page would receive is a file from the user's disk. */
function dropsFiles(params: Record<string, unknown> | undefined): boolean {
  const data = params?.data;
  if (typeof data !== "object" || data === null) return false;
  const files = (data as { files?: unknown }).files;
  return files !== undefined && !(Array.isArray(files) && files.length === 0);
}

/**
 * Event domains never relayed, beyond the refused ones: the network's events carry every
 * request's and response's headers (`Cookie`, `Set-Cookie`, `Authorization`, the raw header
 * text), and an audit issue about a cookie can carry the raw cookie line. Cookies leave Chrome
 * only through the import the user confirms page by page.
 */
const UNRELAYED_EVENT_DOMAINS = new Set(["Network", "Audits"]);

/** Whether a CDP event of a driven tab may go to the server that drives it. */
export function isRelayedCdpEvent(method: string): boolean {
  const domain = method.split(".", 1)[0] ?? "";
  return !UNRELAYED_EVENT_DOMAINS.has(domain) && !REFUSED_DOMAINS.has(domain);
}
