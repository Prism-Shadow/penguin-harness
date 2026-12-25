/**
 * Chrome's access to this profile's cookies, which only an import the user allows needs. The
 * manifest declares `cookies` and every site's host permission as optional, so installing the
 * extension asks for neither, and nothing else it does needs them: tabs are driven through
 * chrome.debugger, and the paired server answers CORS for the extension's own origin.
 *
 * The consent page requests the access from the user's click on Allow, since Chrome grants an
 * optional permission only from a user gesture. Chrome asks the user itself only when the access
 * would add a warning to those already shown at install; the debugger permission's warning
 * already covers every site, so Chrome usually grants it at once. Once granted it stays, so the
 * next import asks on the consent page only; the user can take it back in chrome://extensions,
 * and the next Allow requests it again. Holding it adds nothing a paired server could reach: the
 * worker reads cookies only after an Allow.
 */

/** What reading every cookie of the profile takes: the API, and every site's host permission. */
export const COOKIE_ACCESS = {
  permissions: ["cookies"],
  origins: ["*://*/*"],
} satisfies chrome.permissions.Permissions;

/**
 * Asks Chrome for the access, from the user's click: call it before anything awaits in the click
 * handler, or Chrome refuses for want of a gesture. True once it is granted (at once if it already
 * was); false if the user declines Chrome's prompt or Chrome refuses.
 */
export async function requestCookieAccess(): Promise<boolean> {
  try {
    return await chrome.permissions.request(COOKIE_ACCESS);
  } catch {
    return false;
  }
}

/**
 * Every cookie of the profile's own store. Without the access the read is refused
 * `import_declined`: chrome.cookies would be missing, or answer only for the sites it may read.
 */
export async function readAllCookies(): Promise<chrome.cookies.Cookie[]> {
  if (!(await chrome.permissions.contains(COOKIE_ACCESS)) || chrome.cookies === undefined) {
    throw new Error("import_declined");
  }
  return chrome.cookies.getAll({});
}
