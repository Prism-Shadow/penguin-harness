/**
 * The update button beside the account, as the pinned sidebar and the collapsed rail draw it:
 * shown only while the update has something to do or something moving (lib/update-flow.ts's
 * `updateButtonModel`), and opening the update dialog in every state. Passive: the update flow's
 * owner (the App info dialog, mounted by the app layout) drives the polling.
 */
import { RailUpdateButton, SidebarUpdateButton } from "@prismshadow/penguin-ui";
import { S } from "../../lib/strings";
import { updateButtonModel } from "../../lib/update-flow";
import { updateButtonCopy } from "../../lib/update-button-copy";
import { openUpdateDialog, useUpdateFlow } from "../../lib/use-update-flow";

/** The pinned sidebar's button. `beforeOpen` lets the account row close its own menu first. */
export function SidebarUpdate({ beforeOpen }: { beforeOpen?: () => void }) {
  const { flow } = useUpdateFlow();
  const model = updateButtonModel(flow);
  if (model === null) return null;
  const copy = updateButtonCopy(model);
  return (
    <SidebarUpdateButton
      text={copy.text}
      sentence={copy.sentence}
      busy={copy.busy}
      busyLabel={S.common.loading}
      onClick={() => {
        beforeOpen?.();
        openUpdateDialog();
      }}
    />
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
