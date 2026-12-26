/**
 * Lazy stylesheet loader for pruned `@prismshadow/penguin-kit` component styles (`kit-extra-*.css`).
 *
 * In production builds, `optimize-web-css` moves kit-owned rules unused by the host app into
 * `assets/kit-extra-<hash>.css` and records its URL in `<meta name="penguin-kit-extra-css">` in
 * `index.html`. The host app itself never loads this stylesheet; runtime plugin hosts call and
 * await `ensureKitExtraStyles()` before rendering third-party plugin UI for the first time so
 * pruned kit components render styled on first paint with zero FOUC.
 */

export const KIT_EXTRA_META_NAME = "penguin-kit-extra-css";
export const KIT_EXTRA_LINK_ATTR = "data-kit-extra";

interface DocLoadState {
  href: string;
  pending: Promise<void> | null;
  settled: boolean;
  warned: boolean;
}

const stateByDoc = new WeakMap<Document, DocLoadState>();

/** Reads the build-emitted `kit-extra-*.css` URL from `<meta name="penguin-kit-extra-css">`, or null. */
export function kitExtraStylesHref(doc: Document = document): string | null {
  const meta = doc.querySelector<HTMLMetaElement>(`meta[name="${KIT_EXTRA_META_NAME}"]`);
  const href = meta?.getAttribute("content")?.trim() ?? "";
  return href.length > 0 ? href : null;
}

/**
 * Inserts `<link rel="stylesheet" data-kit-extra>` into `doc.head` at most once and resolves
 * once the stylesheet has loaded (or once on error after logging a single warning so plugin UI
 * still renders).
 *
 * Resolves immediately when `document` is unavailable or `<meta name="penguin-kit-extra-css">`
 * is absent (dev mode / unpruned builds).
 */
export function ensureKitExtraStyles(doc?: Document): Promise<void> {
  const targetDoc = doc ?? (typeof document !== "undefined" ? document : null);
  if (targetDoc === null) return Promise.resolve();

  const href = kitExtraStylesHref(targetDoc);
  if (href === null) return Promise.resolve();

  let state = stateByDoc.get(targetDoc);
  if (state && state.href === href) {
    if (state.settled) return Promise.resolve();
    if (state.pending !== null) return state.pending;
  }

  const head = targetDoc.head;
  if (!head) return Promise.resolve();

  const existing = head.querySelector<HTMLLinkElement>(`link[${KIT_EXTRA_LINK_ATTR}]`);
  if (existing && existing.getAttribute("href") === href && existing.sheet !== null) {
    stateByDoc.set(targetDoc, { href, pending: null, settled: true, warned: false });
    return Promise.resolve();
  }

  const nextState: DocLoadState = { href, pending: null, settled: false, warned: false };
  state = nextState;
  stateByDoc.set(targetDoc, nextState);

  const run = new Promise<void>((resolve) => {
    const link =
      existing && existing.getAttribute("href") === href
        ? existing
        : targetDoc.createElement("link");
    const isNew = link !== existing;
    if (isNew) {
      link.rel = "stylesheet";
      link.setAttribute(KIT_EXTRA_LINK_ATTR, "");
      link.href = href;
    }

    const cleanup = () => {
      link.removeEventListener("load", onLoad);
      link.removeEventListener("error", onError);
    };
    const onLoad = () => {
      cleanup();
      nextState.settled = true;
      nextState.pending = null;
      resolve();
    };
    const onError = () => {
      cleanup();
      link.remove();
      if (!nextState.warned) {
        nextState.warned = true;
        console.warn(`[kit-extra-styles] Failed to load ${href}; rendering plugin UI anyway.`);
      }
      nextState.settled = true;
      nextState.pending = null;
      resolve();
    };

    link.addEventListener("load", onLoad, { once: true });
    link.addEventListener("error", onError, { once: true });

    if (isNew) {
      // Insert immediately after the main bundled stylesheet so kit-extra rules stay beside it and
      // ahead of any runtime-appended theme-pack links. The build may link several `index-*.css`;
      // the app's own, which names the cascade layers in their order, is the last of them.
      const mainSheet = [
        ...head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href*="/assets/index-"]'),
      ].at(-1);
      if (mainSheet) {
        mainSheet.after(link);
      } else {
        head.appendChild(link);
      }
    }
  });

  nextState.pending = run;
  return run;
}

/** Test-only helper to clear cached per-document load state. */
export function resetKitExtraStylesForTest(doc: Document = document): void {
  stateByDoc.delete(doc);
}
