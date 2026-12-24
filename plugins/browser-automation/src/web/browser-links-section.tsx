/**
 * Settings › Chats & notifications: where a plain click on a conversation's web link opens. Only
 * the desktop app's window with the built-in browser in use can open it inside the app, so the row
 * is there only then. It applies on the click, and a refusal puts the stored choice back.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import type { BrowserBackendResponse } from "@prismshadow/penguin-server/api";
import { InsetGroup, InsetGroupContent, Segmented, SegmentedItem } from "@prismshadow/penguin-kit";
import { LinkIcon } from "kubai-icons-react/line";
import { SettingRow } from "./browser-kit";
import * as api from "./api";
import { S } from "./strings";
import { setBrowserLinks } from "./browser-actions";
import { browserState, subscribeBrowser } from "./browser-store";

/** Whether a link click can open in the built-in browser of this window. */
export function linksChoosable(choice: BrowserBackendResponse | null, hostsPages: boolean) {
  return hostsPages && choice?.backend === "builtin" && choice.choices.includes("builtin");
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
  const [choice, setChoice] = useState<BrowserBackendResponse | null>(null);
  const readBackend = () => browserState().backend;
  const backend = useSyncExternalStore(subscribeBrowser, readBackend, readBackend);
  const readHostsPages = () => browserState().supported;
  const hostsPages = useSyncExternalStore(subscribeBrowser, readHostsPages, readHostsPages);
  useEffect(() => {
    if (!hostsPages) return;
    api
      .getBrowserBackend()
      .then(setChoice)
      .catch(() => setChoice(null));
  }, [backend, hostsPages]);
  if (!linksChoosable(choice, hostsPages)) return null;
  return (
    <InsetGroup>
      <InsetGroupContent>
        <LinksRow />
      </InsetGroupContent>
    </InsetGroup>
  );
}
