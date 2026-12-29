/** The model dialog on the models page. */
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import { guardLeave, toast } from "@prismshadow/penguin-kit";
import { S, useTheme, sameModelRef, useToolBindings } from "@prismshadow/penguin-web/internal";
import { type UsageTarget } from "./default-models";
import { EDIT_MODEL_PARAM, EDIT_PRICE_PARAM, EDIT_PROVIDER_PARAM } from "../connect-link";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { nextPointers, refMapKey, rowRef, type RowState } from "./model-rows";
import type { ModelsTable } from "./use-models-table";
import { MODEL_DRAFT, ModelDialog } from "./model-dialog";

/** The model dialog, opened from a row, a provider's "Add model" or an address. */
export function useModelEditor(
  projectId: string | null,
  isOwner: boolean,
  table: ModelsTable,
  {
    usageOf,
    toolBindings,
    detectedEnvKeys: envKeysDetected,
  }: {
    usageOf: (row: RowState | undefined) => UsageTarget[];
    toolBindings: ReturnType<typeof useToolBindings>;
    detectedEnvKeys: ReadonlySet<string>;
  },
) {
  const { rows, providers, defaultModel, visionModel, usedTokens, persist } = table;
  const { currency } = useTheme();
  const [editing, setEditing] = useState<ModelRefDto | null>(null);
  /** What it was opened for from elsewhere: the settings (modelEditPath) or the price (modelPricePath). */
  const [openAt, setOpenAt] = useState<"key" | "price" | null>(null);
  /** Opened to move the row into Custom, whose protocol and base URL are picked in there. */
  const [moved, setMoved] = useState(false);
  /** The provider a new model goes to. */
  const [addingTo, setAddingTo] = useState<string | null>(null);
  /** Counts the openings: each has a draft of its own, one that comes while the last still fades too. */
  const [opening, setOpening] = useState(0);
  const start = (
    what: { editing: ModelRefDto } | { addingTo: string },
    { at = null, moved = false }: { at?: "key" | "price" | null; moved?: boolean } = {},
  ) => {
    setEditing("editing" in what ? what.editing : null);
    setAddingTo("addingTo" in what ? what.addingTo : null);
    setOpenAt(at);
    setMoved(moved);
    setOpening((n) => n + 1);
  };

  // A failed request's way here, once.
  const [searchParams, setSearchParams] = useSearchParams();
  const editProvider = searchParams.get(EDIT_PROVIDER_PARAM);
  const editModel = searchParams.get(EDIT_MODEL_PARAM);
  useEffect(() => {
    if (editProvider === null || editModel === null || rows === null) return;
    const next = new URLSearchParams(searchParams);
    next.delete(EDIT_PROVIDER_PARAM);
    next.delete(EDIT_MODEL_PARAM);
    next.delete(EDIT_PRICE_PARAM);
    setSearchParams(next, { replace: true });
    // The page keeps a dialog that was left open: its edits are asked about before another takes its place.
    const at = searchParams.has(EDIT_PRICE_PARAM) ? "price" : "key";
    const asked = { provider: editProvider, modelId: editModel };
    void guardLeave(() => start({ editing: asked }, { at }), MODEL_DRAFT);
  }, [editProvider, editModel, rows, searchParams, setSearchParams]);

  /**
   * A tool model's "Use model" and "Stop using model": each job it can serve, or is chosen for, one by
   * one, and one toast names the ones that took it. A refused write is its own toast.
   */
  const assign = async (ref: ModelRefDto, use: boolean): Promise<boolean> => {
    const row = rows?.find((r) => sameModelRef(rowRef(r), ref));
    const done: string[] = [];
    for (const target of usageOf(row).filter((t) => t.current !== use)) {
      if (await toolBindings.bind(target.key, use ? ref : null)) done.push(target.title);
    }
    if (done.length > 0) toast.success(use ? S.models.used(done) : S.models.stoppedUsing(done));
    return done.length > 0;
  };

  const editingRow =
    editing !== null ? rows?.find((r) => sameModelRef(rowRef(r), editing)) : undefined;
  const close = () => {
    setEditing(null);
    setOpenAt(null);
    setMoved(false);
    setAddingTo(null);
  };
  const dialog = (
    <DialogPresence
      when={
        projectId && rows && (addingTo !== null || editingRow)
          ? { projectId, rows, addingTo, editingRow }
          : null
      }
    >
      {({ projectId, rows, addingTo, editingRow }, presence) => (
        <ModelDialog
          key={opening}
          projectId={projectId}
          row={addingTo !== null ? null : (editingRow ?? null)}
          addProvider={addingTo ?? "custom"}
          movedToCustom={moved}
          openAt={openAt}
          existingRefs={rows.map(rowRef)}
          providers={providers}
          detectedEnvKeys={envKeysDetected}
          currency={currency}
          canEdit={isOwner}
          isDefault={editingRow !== undefined && sameModelRef(rowRef(editingRow), defaultModel)}
          isVisionModel={editingRow !== undefined && sameModelRef(rowRef(editingRow), visionModel)}
          usage={usageOf(editingRow)}
          usageBusy={toolBindings.busy}
          usedTokens={
            editingRow &&
            usedTokens &&
            (usedTokens.get(refMapKey(editingRow.provider, editingRow.modelId)) ?? 0)
          }
          onClose={close}
          onSubmit={async (next, action) => {
            const isNew = addingTo !== null;
            let ok: boolean;
            if (action === "use") {
              ok = await assign(rowRef(next), true);
            } else if (action === "stopUsing") {
              ok = await assign(rowRef(next), false);
            } else if (action === "remove") {
              // As loaded: the draft's id may have been edited and would match no row.
              const removed = next.original;
              ok = await persist(
                rows.filter((r) => !sameModelRef(rowRef(r), removed)),
                sameModelRef(removed, defaultModel) ? undefined : defaultModel,
                sameModelRef(removed, visionModel) ? undefined : visionModel,
              );
            } else {
              const nextRows = isNew
                ? [...rows, next]
                : rows.map((r) => (sameModelRef(rowRef(r), editing) ? next : r));
              const ptr = nextPointers({
                editing: isNew ? null : editing,
                ref: rowRef(next),
                action,
                defaultModel,
                visionModel,
              });
              ok = await persist(nextRows, ptr.defaultModel, ptr.visionModel);
            }
            if (ok) close();
            return ok;
          }}
          {...presence}
        />
      )}
    </DialogPresence>
  );
  return {
    dialog,
    open: (row: RowState, moved = false) => start({ editing: rowRef(row) }, { moved }),
    add: (provider: string) => start({ addingTo: provider }),
  };
}
