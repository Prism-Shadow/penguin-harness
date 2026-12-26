/**
 * The agent browser's round trips to the server, each paired with the local change that makes
 * it feel immediate. Components call these; none of them throws.
 */
import type {
  BrowserBackend,
  BrowserLinks,
  BuiltinBrowserTab,
} from "@prismshadow/penguin-server/api";
import { toastAttention, toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "./api";
import { ApiError, apiErrorText, openPanel, toastApiError } from "@prismshadow/penguin-web-plugin";
import { S } from "./strings";
import { browserState, dispatchBrowser } from "./browser-store";
import { NO_BROWSER_SCOPE, type BrowserGuest } from "./browser-state";

const opening = new Map<Promise<unknown>, string>();

/**
 * Reads availability and the registry. A refusal — an older server without the route, an
 * account that is not an admin — means the browser cannot be used from here; a network
 * failure says nothing either way and keeps what is known.
 */
export async function refreshBrowserStatus(): Promise<void> {
  try {
    dispatchBrowser({ type: "status", status: await api.getBuiltinBrowserStatus() });
  } catch (err) {
    if (err instanceof ApiError && err.status !== 0) dispatchBrowser({ type: "unreachable" });
  }
}

/**
 * Reads the browser's settings (its homepage). A refusal or a network failure keeps what is
 * known: an older server without the route simply has no homepage to offer.
 */
export async function refreshBrowserSettings(): Promise<void> {
  try {
    dispatchBrowser({ type: "settings", settings: await api.getBuiltinBrowserSettings() });
  } catch {
    // Nothing to do: the toolbar goes on without a Home button.
  }
}

/**
 * Opens a tab and brings it to the front: at `url`, or else at the new-tab page the server
 * picks, the homepage, or a blank page without one. The tab once it exists, else null. While
 * the request is on its way the store counts it, so the panel does not open the new-tab page
 * beside it.
 */
export function openBrowserTab(
  url?: string,
  target: Pick<ReturnType<typeof browserState>, "scope" | "projectId"> = browserState(),
  group?: api.ManagedBrowserGroup,
  userPage = false,
): Promise<BuiltinBrowserTab | null> {
  const scope = target.scope;
  const request = openInScope(scope, target.projectId, url, group, userPage);
  opening.set(request, scope);
  void request.finally(() => opening.delete(request));
  return request;
}

async function openInScope(
  scope: string,
  projectId: string | null,
  url?: string,
  group?: api.ManagedBrowserGroup,
  userPage = false,
): Promise<BuiltinBrowserTab | null> {
  dispatchBrowser({ type: "opening", delta: 1, scope });
  try {
    // A conversation on a machine: this server holds its pages, opened for the machine's Session.
    const machineId = group?.machineId ?? null;
    const { tab } =
      group !== undefined && machineId === null
        ? await api.openManagedPage(group, url)
        : await api.openBuiltinBrowserTab({
            activate: true,
            ...(projectId === null ? {} : { projectId }),
            ...(url === undefined ? {} : { url }),
            ...(scope === NO_BROWSER_SCOPE ? {} : { sessionId: scope }),
            ...(machineId === null ? {} : { machineId }),
            ...(userPage ? { userPage } : {}),
          });
    return tab;
  } catch (err) {
    toastApiError(err, { text: S.builtinBrowser.openFailed(apiErrorText(err)) });
    return null;
  } finally {
    dispatchBrowser({ type: "opening", delta: -1, scope });
  }
}

/** A draft's pages follow its first send, after any outstanding opens have been claimed. */
export async function adoptBrowserSession(fromSessionId: string, sessionId: string): Promise<void> {
  if (fromSessionId === sessionId || fromSessionId === NO_BROWSER_SCOPE) return;
  const state = browserState();
  if (!state.supported) return;
  const pending = [...opening]
    .filter(([, scope]) => scope === fromSessionId)
    .map(([request]) => request);
  if (
    pending.length === 0 &&
    !state.guests.some((guest) => guest.scope === fromSessionId) &&
    !state.tabs.some((tab) => tab.sessionId === fromSessionId)
  )
    return;
  await Promise.all(pending);
  try {
    await api.adoptBuiltinBrowserSession(fromSessionId, sessionId);
    dispatchBrowser({
      type: "event",
      event: { type: "builtin_browser_session", fromSessionId, sessionId },
    });
  } catch (err) {
    toastApiError(err);
  }
}

/**
 * A link from the conversation, opened in the agent browser: the Browser panel comes up in the
 * dock of the conversation on screen, and the link opens in a new tab — the same request as the
 * panel's own new tab, so the page joins this conversation's tabs (in the user's Chrome, its tab
 * comes to the front there). It is the user's page (`userPage`): an agent's command that names
 * no tab never lands in it.
 */
export function openLinkInBrowser(url: string): void {
  openPanel("builtin-browser");
  void openBrowserTab(url, browserState(), undefined, true);
}

/**
 * Where the user's link clicks open: at once here, then stored. A refusal puts the stored choice
 * back and says why.
 */
export async function setBrowserLinks(links: BrowserLinks): Promise<void> {
  const before = browserState().links;
  if (links === before) return;
  dispatchBrowser({ type: "links", links });
  try {
    const saved = await api.putBrowserLinks(links);
    dispatchBrowser({ type: "links", links: saved.links });
  } catch (err) {
    dispatchBrowser({ type: "links", links: before });
    toastApiError(err, { text: S.browserSettings.linksFailed(apiErrorText(err)) });
  }
}

/**
 * Brings a tab to the front here at once; the server's next registry snapshot confirms it. A
 * tab of the user's Chrome comes to the front in Chrome too.
 */
export function activateBrowserTab(
  tabId: number,
  backend: BrowserBackend = "builtin",
  group?: api.ManagedBrowserGroup,
): void {
  dispatchBrowser({ type: "activated", tabId, backend });
  // A machine's pages are this server's own: only a local group goes through its managed routes.
  void (
    group !== undefined && group.machineId === null
      ? api.activateManagedPage(group, tabId)
      : api.activateBuiltinBrowserTab(tabId)
  ).catch(() => undefined);
}

/**
 * Closes a tab of the user's Chrome: it leaves the strip at once, and the extension closes it in
 * Chrome. A failure says why; the next tab list puts the tab back if it is still open.
 */
export function closeChromeTab(tabId: number): void {
  dispatchBrowser({ type: "chrome-closed", tabId });
  void api.closeBuiltinBrowserTab(tabId).catch((err: unknown) => {
    if (!(err instanceof ApiError && err.status === 404)) {
      toastApiError(err, { text: S.builtinBrowser.closeFailed(apiErrorText(err)) });
    }
  });
}

/** Loads an address in a tab of the user's Chrome (the panel hosts no page to load it in). */
export function navigateChromeTab(tabId: number, url: string): void {
  void api.navigateBuiltinBrowserTab(tabId, url).catch((err: unknown) => {
    toastApiError(err, { text: S.builtinBrowser.openFailed(apiErrorText(err)) });
  });
}

/**
 * Moves this user's agents to another backend. The server tells every window of theirs, this
 * one included; the toast says what changed. While an agent acts in the browser being left the
 * server refuses, and the toast says to wait — nothing is asked, nothing changes. True once
 * switched.
 */
export async function switchBrowserBackend(backend: BrowserBackend): Promise<boolean> {
  try {
    await api.putBrowserBackend(backend);
  } catch (err) {
    if (err instanceof ApiError && err.code === "action_in_flight") {
      toastAttention(S.builtinBrowser.switchRefused);
    } else {
      toastApiError(err, { text: S.builtinBrowser.switchFailed(apiErrorText(err)) });
    }
    return false;
  }
  dispatchBrowser({ type: "event", event: { type: "builtin_browser_backend", backend } });
  toastSuccess(
    backend === "chrome" ? S.builtinBrowser.switchedToChrome : S.builtinBrowser.switchedToBuiltin,
  );
  await refreshBrowserStatus();
  return true;
}

/**
 * Closes a tab. The page leaves this window at once — removing its element ends the guest,
 * and the shell reports that to the server itself — so the request only tells the server
 * (and any other window) sooner; a 404 means the server had already dropped it.
 */
export function closeBrowserTab(tabId: number, group?: api.ManagedBrowserGroup): void {
  if (group !== undefined && group.machineId === null) {
    void api.closeManagedPage(group, tabId).catch((err) => toastApiError(err));
    return;
  }
  dispatchBrowser({ type: "closed", tabId });
  void api.closeBuiltinBrowserTab(tabId).catch(() => undefined);
}

/**
 * A guest attached and knows its tab id: record it, then claim the open request it answers.
 * Another window claiming first (409) removes this copy. Any other failure keeps the page —
 * the shell has registered it as a tab either way, it just answers no request.
 */
export async function claimGuest(guest: BrowserGuest, tabId: number): Promise<void> {
  dispatchBrowser({ type: "attached", key: guest.key, tabId });
  try {
    await api.claimBuiltinBrowserTab(guest.requestId, tabId);
  } catch (err) {
    if (err instanceof ApiError && err.status === 409)
      dispatchBrowser({ type: "rejected", key: guest.key });
    return;
  }
  // Activating is idempotent server-side, and asking here does not depend on whether the
  // request that opened the tab already made it active.
  if (guest.activate) activateBrowserTab(tabId);
}

/**
 * Takes control of a tab from the agent whose turn holds it (`user`), or hands it back (`agent`).
 * The server's lease event moves the shield and the buttons; the answer is applied at once too,
 * so the click is felt before the event arrives. A refusal (the turn ended meanwhile) is a toast,
 * followed by a status read that drops the stale lease.
 */
export async function switchTabControl(tabId: number, to: "user" | "agent"): Promise<void> {
  try {
    const { lease } = await api.controlBuiltinBrowserTab(tabId, to);
    dispatchBrowser({
      type: "event",
      event: {
        type: "builtin_browser_control",
        backend: browserState().backend,
        sessionId: lease.sessionId,
        lease,
      },
    });
  } catch (err) {
    toastApiError(err, { text: S.builtinBrowser.controlFailed(apiErrorText(err)) });
    void refreshBrowserStatus();
  }
}
