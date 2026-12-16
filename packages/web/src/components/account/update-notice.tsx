/**
 * The one-time notice after the app runs a newer version: a small dialog "Updated to vX.Y.Z"
 * with "See what's new", which opens the App info dialog at its release notes, and "Got it". The
 * cross and Esc are "Got it". Whether it shows is lib/update-notice.ts's decision, made once per
 * page load against the account's record of the version it last ran.
 *
 * The running version is the app's own: the shell's in the desktop window (the window may talk
 * to a server of another build), the server's everywhere else. A desktop window whose app is not
 * linked has no version to compare, so nothing is decided. A prefs read that fails decides
 * nothing either — the notice neither shows nor records. Mounted once by the app layout.
 */
import { useEffect, useRef, useState } from "react";

import { Button, Modal } from "@prismshadow/penguin-ui";
import * as api from "../../api/endpoints";
import { S } from "../../lib/strings";
import { updateModeFor } from "../../lib/update-flow";
import { LAST_SEEN_VERSION_KEY, updateNoticeDecision } from "../../lib/update-notice";
import { useDesktopUpdate } from "../../lib/use-desktop-update";
import { openAppInfo } from "../../lib/use-update-flow";
import { useVersionInfo } from "../../lib/use-version-info";
import { useAuth } from "../../state/auth";

export function UpdateNotice() {
  const { sessionVia } = useAuth();
  const mode = updateModeFor({ sessionVia });
  // Passive reads: the badges' owner fetches the server version, the update flow's owner the
  // shell's snapshot.
  const { version } = useVersionInfo(false);
  const { status } = useDesktopUpdate(false, false);
  const current = mode === "client" ? (status?.appVersion ?? null) : (version?.version ?? null);
  const [shown, setShown] = useState<string | null>(null);
  const decided = useRef(false);

  useEffect(() => {
    if (current === null || decided.current) return;
    decided.current = true;
    void api
      .getPrefs()
      .then(({ prefs }) => {
        const decision = updateNoticeDecision(prefs[LAST_SEEN_VERSION_KEY], current);
        // Recorded as the notice shows, not as it is closed: a window closed with the notice up
        // has still told the account.
        if (decision.record) {
          void api.putPrefs({ [LAST_SEEN_VERSION_KEY]: current }).catch(() => undefined);
        }
        if (decision.show) setShown(current);
      })
      .catch(() => undefined);
  }, [current]);

  const close = () => setShown(null);
  return (
    <Modal
      open={shown !== null}
      title={shown !== null ? S.update.noticeTitle(shown) : ""}
      onClose={close}
      widthClass="sm:max-w-sm"
      footer={
        <>
          <Button size="sm" onClick={close}>
            {S.update.noticeDismiss}
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              close();
              openAppInfo("notes");
            }}
          >
            {S.update.noticeNotes}
          </Button>
        </>
      }
    >
      <p className="text-sm text-fg-muted">{S.update.noticeBody}</p>
    </Modal>
  );
}
