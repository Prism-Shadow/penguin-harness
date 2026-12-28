/**
 * The bottom-right corner column: the long operations' progress cards, with the download window
 * under them (components/downloads/) while it is shown, kept off the chat composer
 * (lib/corner-clearance.ts). Portaled over the page on the toast layer, so it takes no room from
 * the page, the sidebar or a conversation's docks; mounted once at the app's root, outside every
 * page, so navigating never takes it away.
 */
import { ProgressToasts } from "@prismshadow/penguin-ui";
import { DownloadsPanel, useDownloadsPanelShown } from "../components/downloads/downloads-panel";
import { useCornerPlace } from "../lib/corner-clearance";

export function CornerStack() {
  const place = useCornerPlace();
  const downloads = useDownloadsPanelShown();
  return <ProgressToasts after={downloads ? <DownloadsPanel /> : null} place={place} />;
}
