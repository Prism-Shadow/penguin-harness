/**
 * The questions before an Agent gets at a Chrome a person is signed in to: choosing one's own Chrome
 * as the Agents' browser, and letting everyone on the server connect theirs. Going back asks
 * nothing here. Each says what it opens, and for whom.
 */
import { ConfirmDialog } from "./browser-kit";
import { S } from "./strings";

interface Asked {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

/** Before the user's own Chrome becomes the browser their Agents use. */
export function OwnChromeConfirm({ open, onClose, onConfirm }: Asked) {
  return (
    <ConfirmDialog
      open={open}
      tone="default"
      title={S.browserSettings.ownTitle}
      onClose={onClose}
      onConfirm={() => {
        onClose();
        onConfirm();
      }}
      confirmLabel={S.browserSettings.ownYes}
      cancelLabel={S.common.cancel}
    >
      {S.browserSettings.ownBody}
    </ConfirmDialog>
  );
}

/** Before every user of the server can connect a Chrome. */
export function ExtensionsOnConfirm({ open, onClose, onConfirm }: Asked) {
  return (
    <ConfirmDialog
      open={open}
      tone="default"
      title={S.browserSettings.onTitle}
      onClose={onClose}
      onConfirm={() => {
        onClose();
        onConfirm();
      }}
      confirmLabel={S.browserSettings.on}
      cancelLabel={S.common.cancel}
    >
      {S.browserSettings.onBody}
    </ConfirmDialog>
  );
}
