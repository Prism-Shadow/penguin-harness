/**
 * The hook packages of an Agent (agent_state/hooks/<name>/, scripts the harness runs at the loop's
 * hook points): a row each with its export and uninstall, and the import dialog.
 */
import { useState } from "react";
import type { ReactNode } from "react";
import type { HookItem } from "@prismshadow/penguin-library-plugin/types";
import { Badge, toast } from "@prismshadow/penguin-kit";
import { FishingHookIcon } from "lucide-react";
import { ConfirmDialog } from "./kit-parts";
import { PartRow, RowMenu, SourceMark, partMenu } from "./part-row";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  useLocale,
  useProject,
  useAgentLocation,
  localizedText,
  downloadArchive,
  toastApiError,
  cardBodyClick,
} from "@prismshadow/penguin-web/internal";
import { SkillTile } from "@prismshadow/penguin-web/internal-hub";
import { ChatOrZipImportDialog } from "./chat-or-zip-import-dialog";
import { buildHookImportPrompt } from "./hook-import";
import type { PartRef, PartSource } from "./plugins-subpages";
import {
  type DialogPresenceProps,
  DialogPresence,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** The rows and the one uninstall confirmation they share. */
export function useHookRows({
  agentId,
  agentName,
  onChanged,
  sourceOf,
  onOpenFiles,
  onShowPlugin,
}: {
  agentId: string;
  agentName: string;
  onChanged: () => Promise<void>;
  /** The plugin that installed a hook package, by its name; undefined for the user's own. */
  sourceOf: (name: string) => PartSource | undefined;
  /** Opens a part's own files: the row's body, and its name for the keyboard. */
  onOpenFiles: (part: PartRef) => void;
  /** Shows the plugin a part came from on the Plugins sub-page: its row marked, no detail opened. */
  onShowPlugin: (plugin: string) => void;
}): { row: (hook: HookItem) => ReactNode; modals: ReactNode } {
  const { locale } = useLocale();
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  /** The machine the Agent lives on (null: this server). */
  const machineId = useAgentLocation();
  const [busy, setBusy] = useState(false);
  // Package name pending uninstall confirmation (non-null shows the confirm modal).
  const [removing, setRemoving] = useState<string | null>(null);

  /** "Export as zip": the shared archive download (archive-download.ts); its progress and any failure show in the download panel. */
  const exportHook = async (name: string) => {
    if (!projectId) return;
    try {
      await downloadArchive(api.agentHookArchiveUrl(projectId, agentId, name, machineId), name);
    } catch (e) {
      toastApiError(e);
    }
  };

  /** Confirm modal's "Confirm": uninstall, then always re-read the lists from disk. */
  const confirmRemove = async () => {
    if (!projectId || removing === null) return;
    setBusy(true);
    try {
      await api.uninstallAgentHook(projectId, agentId, removing, machineId);
      toast.success(S.hooks.uninstalledToast(removing, agentName));
      await onChanged();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  };

  const row = (hook: HookItem) => {
    const description = localizedText(locale, hook.description, hook.descriptionZh);
    const source = sourceOf(hook.name);
    const open = () => onOpenFiles({ kind: "hook", name: hook.name, title: hook.name });
    return (
      <PartRow
        key={`hook:${hook.name}`}
        leading={<SkillTile icon={hook.icon} name={hook.name} fallback={FishingHookIcon} />}
        title={<span className="font-mono">{hook.name}</span>}
        onClick={open}
        onBodyClick={cardBodyClick(open)}
        // The plugin's mark, then the hook points it answers at: bare point names that wrap
        // under the name rather than truncating.
        titleTrail={
          <>
            {source !== undefined && (
              <SourceMark source={source} onShow={() => onShowPlugin(source.name)} />
            )}
            {hook.events.map((event) => (
              <Badge key={event} variant="secondary">
                {event}
              </Badge>
            ))}
          </>
        }
        description={description}
        meta={hook.version || undefined}
        getItems={() =>
          busy
            ? []
            : partMenu({
                onExport: { label: S.hooks.exportHook, run: () => void exportHook(hook.name) },
                onUninstall: () => setRemoving(hook.name),
              })
        }
        trailing={<RowMenu name={hook.name} disabled={busy} />}
      />
    );
  };

  // The uninstall confirmation (the shared confirm dialog, the Skill rows' pattern).
  const modals = (
    <DialogPresence when={removing}>
      {(name, presence) => {
        const source = sourceOf(name);
        return (
          <ConfirmDialog
            {...presence}
            title={S.hooks.uninstallConfirmTitle(name)}
            busy={busy}
            onClose={() => setRemoving(null)}
            onConfirm={() => void confirmRemove()}
            confirmLabel={S.skills.uninstall}
            cancelLabel={S.common.cancel}
          >
            <div className="flex flex-col gap-2">
              <p>{S.hooks.uninstallConfirmBody(name, agentName)}</p>
              {source !== undefined && <p>{S.agentPlugins.partFromPluginNote(source.title)}</p>}
            </div>
          </ConfirmDialog>
        );
      }}
    </DialogPresence>
  );

  return { row, modals };
}

/** A chat in which this Agent reviews and installs a hook (hook-import.ts), or a zip. */
export function HookImportDialog({
  projectId,
  agentId,
  onClose,
  onImported,
  ...presence
}: {
  projectId: string;
  agentId: string;
  onClose: () => void;
  /** A zip landed: the sub-page closes the dialog and reads the lists again. */
  onImported: () => void;
} & DialogPresenceProps) {
  const machineId = useAgentLocation();
  return (
    <ChatOrZipImportDialog
      {...presence}
      title={S.hooks.importHook}
      strings={S.hooks}
      multilineSource
      buildPrompt={(source) => buildHookImportPrompt(source, projectId, agentId)}
      agentId={agentId}
      accept=".zip"
      upload={(body) => api.installAgentHookArchive(projectId, agentId, body, machineId)}
      conflictCode="hook_exists"
      onClose={onClose}
      onImported={onImported}
    />
  );
}
