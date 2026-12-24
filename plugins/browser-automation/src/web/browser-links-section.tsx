/**
 * Settings › Chat & notifications: where a plain click on a conversation's web link opens. Only
 * the desktop app's window with the built-in browser in use can open it inside the app, so the row
 * is there only then. It applies on the click, and a refusal puts the stored choice back.
 */
import { useEffect, useSyncExternalStore } from "react";
import { InsetGroup, InsetGroupContent, Segmented, SegmentedItem } from "@prismshadow/penguin-kit";
import { LinkIcon } from "kubai-icons-react/line";
import { SettingRow } from "./browser-kit";
import { S } from "./strings";
import { setBrowserLinks } from "./browser-actions";
import { browserState, subscribeBrowser } from "./browser-store";
import { webviewSupported } from "./webview-registry";

/** What this window's browser said last, so a page that is loaded anew has its row at once. */
const REMEMBERED = "penguin-links-choosable";

function remembered(): boolean {
  try {
    return localStorage.getItem(REMEMBERED) !== "0";
  } catch {
    return true;
  }
}

function remember(choosable: boolean): void {
  try {
    localStorage.setItem(REMEMBERED, choosable ? "1" : "0");
  } catch {
    // No storage: the row starts as a new account's does.
  }
}

/**
 * Whether a link click can open in the built-in browser of this window. Until the server has said
 * which browser is in use it is what it was the last time, and at first the built-in one, which a
 * new account has: the row must not come in after the page and push it down.
 */
export function useLinksChoosable(): boolean {
  const { backend, backends } = useSyncExternalStore(subscribeBrowser, browserState, browserState);
  const known = backends !== null && backends.length > 0;
  const builtin =
    backend === "builtin" && backends?.some((entry) => entry.backend === "builtin") === true;
  useEffect(() => {
    if (known) remember(builtin);
  }, [known, builtin]);
  if (!webviewSupported()) return false;
  return backends === null ? remembered() : builtin;
}

export function LinksRow() {
  const readLinks = () => browserState().links;
  const links = useSyncExternalStore(subscribeBrowser, readLinks, readLinks);
  return (
    <SettingRow
      anchor="browser-links"
      icon={LinkIcon}
      label={S.browserSettings.links}
      labelId="browser-links-label"
      description={S.browserSettings.linksInfo}
    >
      <Segmented
        size="sm"
        aria-labelledby="browser-links-label"
        value={links}
        onValueChange={(next) => void setBrowserLinks(next as typeof links)}
      >
        <SegmentedItem value="builtin">{S.browserSettings.linksBuiltin}</SegmentedItem>
        <SegmentedItem value="system">{S.browserSettings.linksSystem}</SegmentedItem>
      </Segmented>
    </SettingRow>
  );
}

export function BrowserLinksSection() {
  if (!useLinksChoosable()) return null;
  return (
    <InsetGroup>
      <InsetGroupContent>
        <LinksRow />
      </InsetGroupContent>
    </InsetGroup>
  );
}
