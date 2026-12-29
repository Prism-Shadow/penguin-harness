/**
 * The questions before an Agent gets at a Chrome a person is signed in to: choosing one's own Chrome
 * as the Agents' browser, and letting everyone on the server connect theirs. Going back asks
 * nothing here. Each says what it opens, and for whom.
 */
import { ConfirmDialog } from "@prismshadow/penguin-kit";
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
      title={S.browserSettings.ownTitle}
      description={S.browserSettings.ownBody}
      onClose={onClose}
      onConfirm={() => {
        onClose();
        onConfirm();
      }}
      confirmLabel={S.browserSettings.ownYes}
    />
  );
}

/** Before every user of the server can connect a Chrome. */
export function ExtensionsOnConfirm({ open, onClose, onConfirm }: Asked) {
  return (
    <ConfirmDialog
      open={open}
      title={S.browserSettings.onTitle}
      description={S.browserSettings.onBody}
      onClose={onClose}
      onConfirm={() => {
        onClose();
        onConfirm();
      }}
      confirmLabel={S.browserSettings.on}
    />
  );
}
