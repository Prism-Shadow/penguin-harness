/**
 * What a browser whose cookie store is not this server's — the user's own Chrome through the
 * extension, or the person's browser a hub relays to a machine — will not do for it: the raw CDP
 * methods refused before anything reaches the browser, and the CDP events never heard from it.
 * Chrome holds the user's real sign-ins; the page scripts use none of these. The extension holds
 * the same lists on its side (packages/browser-extension/src/policy.ts), so a server that skips
 * them still gets nothing.
 */

/**
 * Raw CDP methods refused: other targets, the browser itself, every way to read or write the
 * user's cookies and stores or to intercept their traffic, the page's security state, files from
 * the user's disk and where downloads go. Events of these domains are not heard either.
 */
const CHROME_REFUSED_DOMAINS = [
  "Target.",
  "Browser.",
  "Storage.",
  "Fetch.",
  "Extensions.",
  "Tethering.",
  "Security.",
];
const CHROME_REFUSED_METHODS = new Set([
  "Network.getAllCookies",
  "Network.getCookies",
  "Network.setCookie",
  "Network.setCookies",
  "Network.deleteCookies",
  "Network.clearBrowserCookies",
  "Network.clearBrowserCache",
  "Network.setRequestInterception",
  // Fetches a URL with the user's credentials and answers with the response's headers.
  "Network.loadNetworkResource",
  // Hands the page a file from the user's disk, or decides where downloads land.
  "DOM.setFileInputFiles",
  "Page.setDownloadBehavior",
]);

/**
 * Event domains never heard from a browser whose cookie store is not this server's, beyond the
 * refused ones: the network's events carry every request's and response's headers, `Cookie`,
 * `Set-Cookie` and `Authorization` among them, and an audit issue about a cookie can carry the
 * raw cookie line. The page scripts listen to neither.
 */
const CHROME_UNHEARD_EVENT_DOMAINS = ["Network.", "Audits."];

/**
 * Whether a raw CDP method is refused on a browser whose cookie store is not this server's: a
 * refused domain or method, or a drag that would drop files from the user's disk on the page
 * (the same disk `DOM.setFileInputFiles` would read).
 */
export function refusedOutsideOwnStore(method: string, params?: Record<string, unknown>): boolean {
  return (
    CHROME_REFUSED_METHODS.has(method) ||
    CHROME_REFUSED_DOMAINS.some((domain) => method.startsWith(domain)) ||
    (method === "Input.dispatchDragEvent" && dropsFiles(params))
  );
}

/** Whether a CDP event may reach this server from a browser whose cookie store is not its own. */
export function heardOutsideOwnStore(method: string): boolean {
  return (
    !CHROME_UNHEARD_EVENT_DOMAINS.some((domain) => method.startsWith(domain)) &&
    !CHROME_REFUSED_DOMAINS.some((domain) => method.startsWith(domain))
  );
}

/** `Input.dispatchDragEvent`'s drag data naming any file. */
function dropsFiles(params: Record<string, unknown> | undefined): boolean {
  const data = params?.data;
  if (typeof data !== "object" || data === null) return false;
  const files = (data as { files?: unknown }).files;
  return files !== undefined && !(Array.isArray(files) && files.length === 0);
}
