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
import { useId } from "react";
import { useStore } from "zustand/react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
  RadioGroup,
  RadioGroupItem,
  Spinner,
} from "@prismshadow/penguin-kit";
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
      <Button variant="outline" onClick={actions.stop}>
        {d.stop}
      </Button>
    ) : run.phase === "plan" && willRestore ? (
      <>
        <Button variant="outline" onClick={actions.close}>
          {d.cancel}
        </Button>
        <Button
          variant={run.replace ? "destructive" : "default"}
          onClick={() => void actions.confirm()}
        >
          {run.replace ? d.confirmReplace : d.confirm}
        </Button>
      </>
    ) : (
      <Button variant="outline" onClick={actions.close}>
        {run.phase === "checking" ? d.cancel : d.close}
      </Button>
    );

  return (
    <Dialog open onOpenChange={(next) => !next && actions.close()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{d.title(S.backup.rows[run.scope].title)}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <RestoreBody run={run} onReplace={actions.setReplace} />
        </DialogBody>
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RestoreBody({
  run,
  onReplace,
}: {
  run: RestoreRun;
  onReplace: (replace: boolean) => void;
}) {
  const d = S.backup.dialog;
  if (run.phase === "checking") {
    return (
      <div role="status" className="flex items-center gap-2 text-sm">
        <Spinner />
        <span>{d.checking}</span>
      </div>
    );
  }
  if (run.phase === "refused") {
    return (
      <p role="alert" className="text-sm">
        {run.problem !== undefined ? d.problem[run.problem] : d.readFailed(run.error ?? "")}
      </p>
    );
  }
  if (run.phase === "running") {
    const p = run.progress;
    const text = p === undefined ? d.checking : d.progress(S.backup.parts[p.part], p.done, p.total);
    return (
      <div role="status" className="flex items-center gap-2 text-sm tabular-nums">
        <Spinner />
        <span>{text}</span>
      </div>
    );
  }
  const { scanned, plan } = run;
  if (scanned === undefined || plan === undefined) return null;
  const { manifest } = scanned;
  const parts = summarizePlan(scanned, plan);
  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex flex-col gap-1">
        <p>
          {d.madeBy(
            formatDateTime(manifest.createdAt),
            manifest.app.version,
            systemName(manifest.source.os),
          )}
        </p>
        {run.serverVersion !== undefined &&
          isNewerVersion(manifest.app.version, run.serverVersion) && (
            <p className="text-xs text-muted-foreground">{d.newer(manifest.app.version)}</p>
          )}
        {scanned.summary.leftOut.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {d.leftOut(scanned.summary.leftOut.length)}
          </p>
        )}
      </div>
      <ul className="flex flex-col gap-2">
        {parts.map((part) => (
          <li key={part.part}>
            <p>{d.planLine(S.backup.parts[part.part], part.add, part.here, part.skipped.length)}</p>
            {part.skipped.length > 0 && (
              <ul className="mt-0.5 flex flex-col gap-1 text-xs text-muted-foreground">
                {part.skipped.map((item) => (
                  <li key={`${item.name}/${item.reason}`} className="flex min-w-0 gap-2">
                    <span className="truncate" title={item.name}>
                      {item.name}
                    </span>
                    <span className="shrink-0">{d.reasons[item.reason] ?? item.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {hasExisting(plan) && <ExistingChoice replace={run.replace} onReplace={onReplace} />}
      {!restoresAnything(parts, run.replace) && (
        <p className="text-muted-foreground">{d.nothingToDo}</p>
      )}
    </div>
  );
}

/** What to do with what is already here: keep it (the default) or replace it, as choice cards. */
function ExistingChoice({
  replace,
  onReplace,
}: {
  replace: boolean;
  onReplace: (replace: boolean) => void;
}) {
  const d = S.backup.dialog;
  const id = useId();
  const choices = [
    { value: "keep", label: d.keep, hint: d.keepHint },
    { value: "replace", label: d.replace, hint: d.replaceHint },
  ] as const;
  return (
    <FieldSet>
      <FieldLegend variant="label">{d.existing}</FieldLegend>
      <RadioGroup
        aria-label={d.existing}
        value={replace ? "replace" : "keep"}
        onValueChange={(value) => onReplace(value === "replace")}
      >
        {choices.map((choice) => (
          <FieldLabel key={choice.value} htmlFor={`${id}-${choice.value}`}>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldTitle>{choice.label}</FieldTitle>
                <FieldDescription>{choice.hint}</FieldDescription>
              </FieldContent>
              <RadioGroupItem value={choice.value} id={`${id}-${choice.value}`} />
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
    </FieldSet>
  );
}
