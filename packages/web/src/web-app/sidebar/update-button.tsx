/**
 * The update button above the account's row: shown only while the update has something to do or
 * something moving (lib/update-flow.ts's `updateButtonModel`), and opening the update dialog in
 * every state. Passive: the update flow's owner (the App info dialog, mounted by the app layout)
 * drives the polling.
 *
 * It is a sidebar row like the account's, outlined: an icon on the icon column (a `Spinner` while
 * something moves: a download, the restart), its short text, and the full sentence (with the
 * version) as its accessible name and, folded, its hint.
 */
import { SidebarMenuButton, Spinner } from "@prismshadow/penguin-kit";
import { RailUpdateButton } from "@prismshadow/penguin-ui";
import { DownloadIcon } from "kubai-icons-react/line";
import { S } from "../../lib/strings";
import { updateButtonModel } from "../../lib/update-flow";
import { updateButtonCopy } from "../../lib/update-button-copy";
import { openUpdateDialog, useUpdateFlow } from "../../lib/use-update-flow";
import { ControlIcon } from "./nav-icon";

export function SidebarUpdate() {
  const { flow } = useUpdateFlow();
  const model = updateButtonModel(flow);
  if (model === null) return null;
  const copy = updateButtonCopy(model);
  return (
    <SidebarMenuButton
      icon={copy.busy ? <Spinner aria-hidden /> : <ControlIcon icon={DownloadIcon} />}
      variant="outline"
      size="compact"
      data-slot="update-button"
      aria-label={copy.sentence}
      tooltip={copy.sentence}
      onClick={openUpdateDialog}
    >
      <span className="min-w-0 truncate">{copy.text}</span>
    </SidebarMenuButton>
  );
}

/** The collapsed rail's square, above the avatar. */
export function RailUpdate() {
  const { flow } = useUpdateFlow();
  const model = updateButtonModel(flow);
  if (model === null) return null;
  const copy = updateButtonCopy(model);
  return (
    <RailUpdateButton
      sentence={copy.sentence}
      busy={copy.busy}
      busyLabel={S.common.loading}
      onClick={openUpdateDialog}
    />
  );
}
