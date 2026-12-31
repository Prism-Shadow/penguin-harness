/** Adding the built-in models the table lacks, and restoring the defaults. */
import { useState } from "react";
import {
  S,
  useUpdateBadges,
  dismissTodo,
  refreshProjectTodos,
} from "@prismshadow/penguin-web/internal";
import { AddNewModelsButton, AddNewModelsConfirm, RestoreDefaultsConfirm } from "./preset-sync";
import type { PresetSyncHost } from "./preset-sync";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import type { ModelsTable } from "./use-models-table";

/** The header's two catalogue actions, and their questions (preset-sync.tsx). */
export function usePresets(
  projectId: string | null,
  isOwner: boolean,
  { rows, adopt, busy, setBusy }: ModelsTable,
) {
  const badges = useUpdateBadges();
  /** The raised badge: a quiet button in the header until it is dismissed. */
  const todo = badges.todos.models;
  /** What an add would bring, dismissed or not. */
  const delta = badges.presetDelta;
  const [addOpen, setAddOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const host: PresetSyncHost | null = projectId
    ? { projectId, adopt, setBusy, refreshTodos: () => refreshProjectTodos(projectId) }
    : null;

  const button = isOwner && delta && host && (
    <AddNewModelsButton
      count={delta.count}
      onOpen={() => setAddOpen(true)}
      disabled={busy || rows === null}
    />
  );
  const dialogs = (
    <>
      <DialogPresence when={delta && addOpen && host ? { delta, host } : null}>
        {({ delta, host }, presence) => (
          <AddNewModelsConfirm
            {...presence}
            host={host}
            title={S.todo.modelsConfirmTitle(delta.count)}
            onDismiss={
              todo &&
              (() => {
                dismissTodo(host.projectId, "models", todo.signature);
                setAddOpen(false);
              })
            }
            items={delta.items}
            busy={syncing}
            setSyncing={setSyncing}
            onClose={() => setAddOpen(false)}
          />
        )}
      </DialogPresence>

      <DialogPresence when={restoreOpen && host}>
        {(host, presence) => (
          <RestoreDefaultsConfirm
            {...presence}
            host={host}
            busy={syncing}
            setSyncing={setSyncing}
            onClose={() => setRestoreOpen(false)}
          />
        )}
      </DialogPresence>
    </>
  );
  return {
    /** Dismissed, it moves to the "…" menu: the models could else only come with Restore defaults. */
    button,
    raised: todo !== undefined,
    delta,
    askAdd: () => setAddOpen(true),
    askRestore: () => setRestoreOpen(true),
    dialogs,
  };
}
