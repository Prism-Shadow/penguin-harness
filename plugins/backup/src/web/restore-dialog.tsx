/**
 * The restore dialog, over the file a row's «Restore…» picked:
 *
 * 1. "Checking the file…" while the whole file is read; a refusal is one sentence in place.
 * 2. The plan: who made the backup and when, one line of counts per part, the skipped items by
 *    name with why, and — only when something is already here — the choice to keep it (the
 *    default) or replace it, with what replacing does. The confirm button reads Restore, or in the
 *    danger colour Replace and restore.
 * 3. The progress: the part under way and its count, and Stop.
 * The dialog closes on the row's result line (backup-section.tsx).
 */
import { useStore } from "zustand/react";
import { Button, ChoiceGroup, Modal, Spinner } from "@prismshadow/penguin-ui";
import { formatDateTime } from "@prismshadow/penguin-web-plugin";
import { isNewerVersion } from "../format/format";
import { restoresAnything, summarizePlan } from "../plan-summary";
import { hasExisting } from "../restore-driver";
import type { BackupPageStore, RestoreRun } from "./backup-state";
import { S } from "./strings";

/** The system a backup was made on, as people name it. */
function systemName(os: string): string {
  if (os === "darwin") return "macOS";
  if (os === "win32") return "Windows";
  if (os === "linux") return "Linux";
  return os;
}

export function RestoreDialog({ store }: { store: BackupPageStore }) {
  const run = useStore(store, (s) => s.run);
  if (run === null) return null;
  const d = S.backup.dialog;
  const actions = store.getState();
  const willRestore =
    run.phase === "plan" &&
    run.scanned !== undefined &&
    run.plan !== undefined &&
    restoresAnything(summarizePlan(run.scanned, run.plan), run.replace);

  const footer =
    run.phase === "running" ? (
      <Button size="sm" onClick={actions.stop}>
        {d.stop}
      </Button>
    ) : run.phase === "plan" && willRestore ? (
      <>
        <Button size="sm" onClick={actions.close}>
          {d.cancel}
        </Button>
        <Button
          size="sm"
          variant={run.replace ? "danger" : "primary"}
          onClick={() => void actions.confirm()}
        >
          {run.replace ? d.confirmReplace : d.confirm}
        </Button>
      </>
    ) : (
      <Button size="sm" onClick={actions.close}>
        {run.phase === "checking" ? d.cancel : d.close}
      </Button>
    );

  return (
    <Modal
      open
      title={d.title(S.backup.rows[run.scope].title)}
      onClose={actions.close}
      footer={footer}
      widthClass="sm:max-w-lg"
    >
      <DialogBody run={run} onReplace={actions.setReplace} />
    </Modal>
  );
}

function DialogBody({
  run,
  onReplace,
}: {
  run: RestoreRun;
  onReplace: (replace: boolean) => void;
}) {
  const d = S.backup.dialog;
  if (run.phase === "checking") {
    return (
      <div className="flex items-center gap-2 text-sm text-fg">
        <Spinner size="sm" label={d.checking} />
        <span aria-hidden>{d.checking}</span>
      </div>
    );
  }
  if (run.phase === "refused") {
    return (
      <p role="alert" className="text-sm text-fg">
        {run.problem !== undefined ? d.problem[run.problem] : d.readFailed(run.error ?? "")}
      </p>
    );
  }
  if (run.phase === "running") {
    const p = run.progress;
    const text = p === undefined ? d.checking : d.progress(S.backup.parts[p.part], p.done, p.total);
    return (
      <div className="flex items-center gap-2 text-sm text-fg tabular-nums">
        <Spinner size="sm" label={text} />
        <span aria-hidden>{text}</span>
      </div>
    );
  }
  const { scanned, plan } = run;
  if (scanned === undefined || plan === undefined) return null;
  const { manifest } = scanned;
  const parts = summarizePlan(scanned, plan);
  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-1">
        <p>
          {d.madeBy(
            formatDateTime(manifest.createdAt),
            manifest.app.version,
            systemName(manifest.source.os),
          )}
        </p>
        {run.serverVersion !== undefined &&
          isNewerVersion(manifest.app.version, run.serverVersion) && (
            <p className="text-xs text-fg-muted">{d.newer(manifest.app.version)}</p>
          )}
        {scanned.summary.leftOut.length > 0 && (
          <p className="text-xs text-fg-muted">{d.leftOut(scanned.summary.leftOut.length)}</p>
        )}
      </div>
      <ul className="space-y-2">
        {parts.map((part) => (
          <li key={part.part}>
            <p>{d.planLine(S.backup.parts[part.part], part.add, part.here, part.skipped.length)}</p>
            {part.skipped.length > 0 && (
              <ul className="mt-0.5 space-y-1 text-xs text-fg-muted">
                {part.skipped.map((item) => (
                  <li key={`${item.name}/${item.reason}`} className="flex min-w-0 gap-2">
                    <span className="truncate">{item.name}</span>
                    <span className="shrink-0">{d.reasons[item.reason] ?? item.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {hasExisting(plan) && (
        <ChoiceGroup
          shape="card"
          aria-label={d.existing}
          value={run.replace ? "replace" : "keep"}
          onChange={(value) => onReplace(value === "replace")}
          options={[
            { value: "keep", label: d.keep, description: d.keepHint },
            { value: "replace", label: d.replace, description: d.replaceHint },
          ]}
        />
      )}
      {!restoresAnything(parts, run.replace) && <p className="text-fg-muted">{d.nothingToDo}</p>}
    </div>
  );
}
