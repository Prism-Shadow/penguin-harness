import { isSafeRelPath } from "@prismshadow/penguin-library-http/contained-file";
import type { WorkbenchPage } from "./page.js";

/** Extracts the first safe relative `renderer.iframe.src` declared in `WebModule.sessionTabs`. */
export function workbenchUiEntryPath(page: Pick<WorkbenchPage, "manifests">): string | null {
  for (const manifest of page.manifests) {
    const tabs = manifest.contributes["WebModule.sessionTabs"];
    if (!Array.isArray(tabs)) continue;
    for (const tab of tabs) {
      const src = (tab as { renderer?: { iframe?: { src?: unknown } } } | null)?.renderer?.iframe
        ?.src;
      if (typeof src !== "string") continue;
      const rel = src.trim().replace(/^\.\//, "");
      if (isSafeRelPath(rel)) return rel;
    }
  }
  return null;
}
