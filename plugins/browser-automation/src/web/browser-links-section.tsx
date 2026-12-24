/**
 * Settings › Chat & notifications: where a plain click on a conversation's web link opens. Only
 * the desktop app's window with the built-in browser in use can open it inside the app, so the row
 * is there only then. It applies on the click, and a refusal puts the stored choice back.
 */
import { useSyncExternalStore } from "react";
import { InsetGroup, InsetGroupContent, Segmented, SegmentedItem } from "@prismshadow/penguin-kit";
import { LinkIcon } from "kubai-icons-react/line";
import { SettingRow } from "./browser-kit";
import { S } from "./strings";
import { setBrowserLinks } from "./browser-actions";
import { browserState, subscribeBrowser } from "./browser-store";

/**
 * Whether a link click can open in the built-in browser of this window. The store knows since the
 * app came up, so the row is there in the page's first frame.
 */
export function useLinksChoosable(): boolean {
  const read = () => {
    const { supported, backend, backends } = browserState();
    return (
      supported &&
      backend === "builtin" &&
      backends?.some((entry) => entry.backend === "builtin") === true
    );
  };
  return useSyncExternalStore(subscribeBrowser, read, read);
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
