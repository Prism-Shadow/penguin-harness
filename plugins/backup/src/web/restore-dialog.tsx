/**
 * The restore dialog, over the file picked with Restore from a file…:
 *
 * 1. "Checking the file…" while the whole file is read; a refusal is one sentence in place.
 * 2. The plan: who made the backup and when, a line of counts per part of the file with a tick to
 *    leave it out (where the file holds more than one), the skipped items by name with why, and —
 *    only when something in the file is already here — the choice to keep it (the default) or replace
 *    it, with what replacing does. The confirm button reads Restore, or, where something will really
 *    be replaced, Replace and restore in the danger colour.
 *    Ticking a part moves nothing: the choice and the buttons stay where they are and are off while
 *    there is nothing for them, and the lines change together once the new plan is there.
 * 3. The progress: the part under way and its count, and Stop.
 * The dialog closes on the card's result line (backup-section.tsx).
 */
import { useId } from "react";
import { useStore } from "zustand/react";
import {
  Button,
  Checkbox,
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
  cn,
} from "@prismshadow/penguin-kit";
import { formatDateTime } from "@prismshadow/penguin-web-plugin";
import { isNewerVersion } from "../format/format";
import { restoresAnything, summarizePlan } from "../plan-summary";
import { hasExisting, type ScannedBackup } from "../restore-driver";
import type { BackupPart, RestorePlan } from "../types";
import type { BackupPageStore, RestoreRun } from "./backup-state";
import { S } from "./strings";

/** The system a backup was made on, as people name it. */
function systemName(os: string): string {
  if (os === "darwin") return "macOS";
  if (os === "win32") return "Windows";
  if (os === "linux") return "Linux";
  return os;
}

/** Whether a restore by this plan would change anything. */
const restores = (of: ScannedBackup | undefined, plan: RestorePlan | undefined, replace: boolean) =>
  of !== undefined && plan !== undefined && restoresAnything(summarizePlan(of, plan), replace);

export function RestoreDialog({ store }: { store: BackupPageStore }) {
  const run = useStore(store, (s) => s.run);
  if (run === null) return null;
  const d = S.backup.dialog;
  const actions = store.getState();
  const willRestore = restores(run.planned, run.plan, run.replace);
  const replaces = run.replace && run.plan !== undefined && hasExisting(run.plan);

  const footer =
    run.phase === "running" ? (
      <Button variant="outline" onClick={actions.stop}>
        {d.stop}
      </Button>
    ) : run.phase === "plan" && restores(run.whole, run.wholePlan, true) ? (
      <>
        <Button variant="outline" onClick={actions.close}>
          {d.cancel}
        </Button>
        <Button
          variant={replaces ? "destructive" : "default"}
          disabled={run.planning === true || !willRestore}
          onClick={() => void actions.confirm()}
        >
          {replaces ? d.confirmReplace : d.confirm}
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
          <DialogTitle>{d.title}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <RestoreBody
            run={run}
            onParts={(parts) => void actions.setParts(parts)}
            onReplace={actions.setReplace}
          />
        </DialogBody>
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RestoreBody({
  run,
  onParts,
  onReplace,
}: {
  run: RestoreRun;
  onParts: (parts: BackupPart[]) => void;
  onReplace: (replace: boolean) => void;
}) {
  const d = S.backup.dialog;
  const id = useId();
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
  const { scanned, plan, planned, whole, wholePlan } = run;
  if (!scanned || !plan || !planned || !whole || !wholePlan) return null;
  const { manifest } = scanned;
  const parts = summarizePlan(planned, plan);
  const held = whole.parts;
  const all = summarizePlan(whole, wholePlan);
  const nothing = !restoresAnything(parts, run.replace);
  // Where a tick or Replace can empty the choice, the line for that has its room from the start.
  const mayEmpty = held.length > 1 || hasExisting(wholePlan);
  const toggle = (part: BackupPart, on: boolean) =>
    onParts(held.filter((p) => (p === part ? on : scanned.parts.includes(p))));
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
        {held.map((name) => {
          const part = parts.find((p) => p.part === name);
          const line =
            part === undefined
              ? d.leftAlone(S.backup.parts[name])
              : d.planLine(S.backup.parts[name], part.add, part.here, part.skipped.length);
          // A part left out keeps its list, faded, so the ticks stay under the pointer.
          const { skipped } = part ?? all.find((p) => p.part === name)!;
          return (
            <li key={name}>
              {held.length > 1 ? (
                <Field orientation="horizontal">
                  <Checkbox
                    id={`${id}-${name}`}
                    checked={scanned.parts.includes(name)}
                    onCheckedChange={(on) => toggle(name, on === true)}
                  />
                  <FieldLabel htmlFor={`${id}-${name}`} className="font-normal">
                    {line}
                  </FieldLabel>
                </Field>
              ) : (
                <p>{line}</p>
              )}
              {skipped.length > 0 && (
                <ul
                  aria-hidden={part === undefined || undefined}
                  className={cn(
                    "mt-0.5 flex flex-col gap-1 ps-6 text-xs text-muted-foreground",
                    part === undefined && "opacity-50",
                  )}
                >
                  {skipped.map((item) => (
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
          );
        })}
      </ul>
      {hasExisting(wholePlan) && (
        <ExistingChoice replace={run.replace} disabled={!hasExisting(plan)} onReplace={onReplace} />
      )}
      {(nothing || mayEmpty) && (
        <p
          aria-hidden={!nothing || undefined}
          className={cn("text-muted-foreground", !nothing && "invisible")}
        >
          {scanned.parts.length === 0 ? d.nothingChosen : d.nothingToDo}
        </p>
      )}
    </div>
  );
}

/** What to do with what is already here: keep it (the default) or replace it, as choice cards. */
function ExistingChoice({
  replace,
  disabled,
  onReplace,
}: {
  replace: boolean;
  /** Nothing of what is ticked is here already. */
  disabled: boolean;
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
        disabled={disabled}
        value={replace ? "replace" : "keep"}
        onValueChange={(value) => onReplace(value === "replace")}
      >
        {choices.map((choice) => (
          <FieldLabel key={choice.value} htmlFor={`${id}-${choice.value}`}>
            <Field orientation="horizontal" data-disabled={disabled || undefined}>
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
