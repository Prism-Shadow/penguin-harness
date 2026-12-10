/**
 * The bottom-right corner column: the long operations' progress cards, with the download panel
 * under them (components/downloads/), kept off the chat composer (lib/corner-clearance.ts).
 */
import { ProgressToasts } from "@prismshadow/penguin-ui";
import { DownloadsLayer } from "../components/downloads/downloads-layer";
import { useCornerPlace } from "../lib/corner-clearance";

export function CornerStack() {
  const place = useCornerPlace();
  return (
    <ProgressToasts after={<DownloadsLayer room={place?.maxHeight ?? null} />} place={place} />
  );
}
