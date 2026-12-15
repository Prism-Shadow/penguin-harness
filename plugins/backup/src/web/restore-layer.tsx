/**
 * The plugin's layer (`WebAppModule.layers`): the restore steps and what comes before and after
 * them, in the desktop app's own window only — a browser and an older desktop app have no
 * shell-step bridge (restore-bridge.ts), and draw nothing here.
 *
 * - The restore steps (restore-wizard.tsx), opened by the page's «Restore from a backup…» or by the
 *   first-run notice. They live here, not in the Settings dialog, so they stay on screen while the
 *   server stops and starts again.
 * - The first-run notice: while the install holds no conversation, an administrator is offered
 *   the restore in a corner card, until one takes it or dismisses it. The server keeps the
 *   dismissal (`/api/admin/backup`'s status), so it holds for every admin and every window.
 * - The end: the shell loads the app afresh on the restored data root, and this layer reads the
 *   run's state on load — a finished run shows the restore's to-dos, with «Enable all» for the
 *   schedules and bots it holds off and a way to the page; closing it forgets the run.
 */
import { useEffect, useState } from "react";
import { useStore } from "zustand/react";
import { Button, Modal, Notice } from "@prismshadow/penguin-ui";
import { requestSettings, toastApiError } from "@prismshadow/penguin-web-plugin";
import type { AdminRestoreResponse } from "../types";
import * as api from "./api";
import { restoreBridge, type RestoreBridge } from "./restore-bridge";
import { closeRestore, openRestore, restoreOpener } from "./restore-opener";
import { reportTodo } from "./restore-report";
import { RestoreRun, RestoreWizard } from "./restore-wizard";
import { S } from "./strings";

export function RestoreLayer() {
  // Decided once: whether this window has the bridge does not change while it is open.
  const [bridge] = useState(restoreBridge);
  return bridge === null ? null : <RestoreHost bridge={bridge} />;
}

function RestoreHost({ bridge }: { bridge: RestoreBridge }) {
  const { open } = useStore(restoreOpener);
  const [firstRun, setFirstRun] = useState(false);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    let live = true;
    void bridge.state().then((s) => {
      if (live && s.phase === "done") setFinished(true);
    });
    // Administrators only: the status read answers 403 to anyone else, who sees no notice.
    api.getBackupStatus().then(
      (status) => {
        if (live) setFirstRun(status.fresh && !status.firstRunDismissed);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge]);

  const dismissFirstRun = () => {
    setFirstRun(false);
    api.dismissFirstRun().catch((err: unknown) => toastApiError(err));
  };

  return (
    <>
      {firstRun && !open && !finished && (
        <div className="fixed bottom-4 right-4 z-popover w-[min(26rem,calc(100vw-2rem))]">
          <Notice
            variant="callout"
            tone="info"
            dismiss={{ label: S.backup.wizard.notNow, onClick: dismissFirstRun }}
            action={{
              label: S.backup.wizard.firstRunAction,
              onClick: () => {
                dismissFirstRun();
                openRestore();
              },
            }}
          >
            {S.backup.wizard.firstRun}
          </Notice>
        </div>
      )}
      {open && !finished && <RestoreWizard bridge={bridge} onClose={closeRestore} />}
      {finished && (
        <RestoreDone
          onClose={() => {
            bridge.reset();
            setFinished(false);
            closeRestore();
          }}
        />
      )}
    </>
  );
}

/** After the reload: the run's steps all done, and what the restore left to do. */
function RestoreDone({ onClose }: { onClose: () => void }) {
  const t = S.backup.restore;
  const [state, setState] = useState<AdminRestoreResponse | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.getRestoreState().then(
      (s) => {
        if (live) setState(s);
      },
      (err: unknown) => toastApiError(err),
    );
    return () => {
      live = false;
    };
  }, []);

  const enableAll = async () => {
    setBusy(true);
    try {
      setState(await api.enableRestored({}));
    } catch (err) {
      toastApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const report = state?.report ?? null;
  const held = (state?.held?.parts.length ?? 0) > 0;
  return (
    <Modal
      open
      title={S.backup.wizard.doneTitle}
      onClose={onClose}
      widthClass="sm:max-w-xl"
      footer={
        <>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              onClose();
              requestSettings({ section: "backup" });
            }}
          >
            {S.backup.title}
          </Button>
          <Button size="sm" onClick={onClose}>
            {S.backup.close}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <RestoreRun run={{ phase: "idle" }} done line={null} />
        {held && (
          <div className="space-y-2">
            <div className="flex min-w-0 items-center gap-3">
              <span className="min-w-0 flex-1 text-sm font-medium">{t.pausedTitle}</span>
              <Button size="sm" variant="primary" loading={busy} onClick={() => void enableAll()}>
                {t.enableAll}
              </Button>
            </div>
            <p className="text-xs text-fg-muted">{t.pausedHint}</p>
          </div>
        )}
        {report !== null && (
          <div>
            <p className="pb-1 text-xs font-medium text-fg-muted">{t.todo}</p>
            <ul className="space-y-1">
              {reportTodo(report).map((line) => (
                <li key={line} className="text-sm">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
