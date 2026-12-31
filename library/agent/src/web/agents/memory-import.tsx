/** Importing a group of memories: what to do with names it already has, and a question before a loss. */
import { useId, useState } from "react";

import type { MemoryImportMode, MemoryScopeInfo } from "@prismshadow/penguin-library-agent/types";
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
  RadioGroup,
  RadioGroupItem,
  toast,
} from "@prismshadow/penguin-kit";

import * as api from "@prismshadow/penguin-web/internal";
import { S, toastApiError } from "@prismshadow/penguin-web/internal";
import { ConfirmDialog } from "./kit-parts";
import {
  MemoryDocumentError,
  importConfirmPlan,
  memoryUploadOf,
  type MemoryImportPlan,
  type MemoryUpload,
} from "./memory-transfer";

export function useMemoryImport({
  projectId,
  agentId,
  machineId,
  onDone,
}: {
  projectId: string | null;
  agentId: string;
  machineId: string | null;
  onDone: () => Promise<void>;
}) {
  const id = useId();
  const [importing, setImporting] = useState<{
    scope: MemoryScopeInfo;
    fileName: string;
    upload: MemoryUpload;
  } | null>(null);
  const [importMode, setImportMode] = useState<MemoryImportMode>("skip");
  const [importPlan, setImportPlan] = useState<MemoryImportPlan | null>(null);
  const [importBusy, setImportBusy] = useState(false);

  const pick = async (scope: MemoryScopeInfo, file: File) => {
    try {
      const upload = memoryUploadOf(new Uint8Array(await file.arrayBuffer()));
      setImportMode("skip");
      setImporting({ scope, fileName: file.name, upload });
    } catch (e) {
      toast.error(e instanceof MemoryDocumentError ? e.message : S.memory.importInvalidFile);
    }
  };

  /** Sends it. One that would destroy something comes back refused, with a plan to confirm. */
  const runImport = async (confirm: boolean) => {
    if (!projectId || !importing) return;
    setImportBusy(true);
    try {
      const res = await api.importMemoryScope(
        projectId,
        agentId,
        importing.scope.scopeKey,
        { mode: importMode, confirm, ...importing.upload },
        machineId,
      );
      const touched = res.added.length + res.overwritten.length + res.removed.length;
      if (touched === 0) toast.success(S.memory.importNothingNew);
      else
        toast.success(
          S.memory.importDone(res.added.length, res.overwritten.length, res.removed.length),
        );
      setImportPlan(null);
      setImporting(null);
      await onDone();
    } catch (e) {
      const plan = confirm ? null : importConfirmPlan(e);
      if (plan !== null) setImportPlan(plan);
      else toastApiError(e);
    } finally {
      setImportBusy(false);
    }
  };

  const dialogs = (
    <>
      <Dialog open={importing !== null} onOpenChange={(open) => !open && setImporting(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{S.memory.importTitle}</DialogTitle>
            <DialogDescription>{S.memory.importWhy}</DialogDescription>
          </DialogHeader>
          {importing && (
            <DialogBody className="flex flex-col gap-4">
              <p className="font-mono text-xs break-all text-muted-foreground">
                {importing.fileName}
              </p>
              <FieldSet>
                <FieldLegend variant="label">{S.memory.importModeLabel}</FieldLegend>
                <RadioGroup
                  name="memory-import-mode"
                  value={importMode}
                  onValueChange={(value) => setImportMode(value as MemoryImportMode)}
                >
                  {(
                    [
                      ["skip", S.memory.importModeSkip, S.memory.importModeSkipHint],
                      ["overwrite", S.memory.importModeOverwrite, S.memory.importModeOverwriteHint],
                      ["replace", S.memory.importModeReplace, S.memory.importModeReplaceHint],
                    ] as const
                  ).map(([value, label, hint]) => (
                    <Field key={value} orientation="horizontal">
                      <RadioGroupItem value={value} id={`${id}-${value}`} />
                      <FieldContent>
                        <FieldLabel htmlFor={`${id}-${value}`}>{label}</FieldLabel>
                        <FieldDescription>{hint}</FieldDescription>
                      </FieldContent>
                    </Field>
                  ))}
                </RadioGroup>
              </FieldSet>
            </DialogBody>
          )}
          <DialogFooter>
            <Button disabled={importBusy} onClick={() => void runImport(false)}>
              {S.memory.importAction}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* What the mode costs, before it runs; cancelling comes back to the choice. */}
      <ConfirmDialog
        open={importPlan !== null}
        tone="danger"
        title={S.memory.importConfirmTitle}
        confirmLabel={S.memory.importAction}
        busy={importBusy}
        onClose={() => setImportPlan(null)}
        onConfirm={() => void runImport(true)}
      >
        <div className="flex flex-col gap-1.5">
          {importPlan && importPlan.overwritten.length > 0 && (
            <p className="wrap-break-word">
              {S.memory.importWillOverwrite(importPlan.overwritten)}
            </p>
          )}
          {importPlan && importPlan.removed.length > 0 && (
            <p className="wrap-break-word">{S.memory.importWillRemove(importPlan.removed)}</p>
          )}
          {importPlan?.replacesIndex && <p>{S.memory.importWillReplaceIndex}</p>}
          <p>{S.memory.importIrreversible}</p>
        </div>
      </ConfirmDialog>
    </>
  );
  return { pick, dialogs };
}
