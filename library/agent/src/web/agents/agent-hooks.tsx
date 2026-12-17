/**
 * The hook packages of one Agent on its settings page's Plugins tab, Hooks sub-page
 * (plugins-tab.tsx): the row each installed package shows, with its uninstall, and the "Import
 * hook" dialog. A package is agent_state/hooks/<name>/ — a manifest plus the scripts the harness
 * runs at the loop's hook points, e.g. after every Task — and the files are the single source of
 * truth, so the tab reads its lists again after every change.
 *
 * A row is the shared list row, read like a Skill's: the icon of the plugin the package came
 * from (the hook glyph when it has none), then the package name with — right beside it — the
 * puzzle mark naming the plugin that installed it, when one did (a press points at that plugin's
 * row on the Plugins sub-page), and the hook points it answers at (one bare chip each — `stop`,
 * `user_prompt` — wrapping under the name), its localized description below, then the version
 * and the "More" menu with Export and Uninstall. The name, and a click anywhere else on the row
 * that is not one of its controls, opens the package's own files read-only (part-files-dialog.tsx). Export downloads the
 * installed directory as a zip; uninstall confirms first, and says which plugin installed the
 * package when one did. Both are member-level, matching the hooks routes.
 *
 * The "Import hook" dialog is the Skills import's (chat-or-zip-import-dialog.tsx) with its two
 * paths: the recommended chat import (a source field taking a URL / repo / local path /
 * description / another tool's hooks config, whose generated review-then-install prompt —
 * hook-import.ts — can be copied or prefilled into a new chat with this Agent) and a zip upload
 * that takes such a package back (409 hook_exists asks before overwriting).
 */
import { useState } from "react";
import type { ReactNode } from "react";
import type { HookItem } from "@prismshadow/penguin-library-plugin/types";
import { toastSuccess } from "@prismshadow/penguin-ui";
import { Badge, DropdownMenuItem, DropdownMenuSeparator } from "@prismshadow/penguin-kit";
import { DownloadIcon, FishingHookIcon, Trash2Icon } from "lucide-react";
import { ConfirmDialog } from "./kit-parts";
import { PartRow, RowMenu, SourceMark } from "./part-row";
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

/**
 * The rows of an Agent's hook packages and the one uninstall confirmation they share. `agentName`
 * names the Agent in the confirmation and the toast; `onChanged` reads the tab's lists again
 * after an uninstall; `sourceOf` names the plugin a package came from, which `onShowPlugin`
 * points at.
 */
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
      toastSuccess(S.hooks.uninstalledToast(removing, agentName));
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
              <SourceMark title={source.title} onShow={() => onShowPlugin(source.name)} />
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
        trailing={
          <RowMenu name={hook.name} disabled={busy}>
            <DropdownMenuItem onClick={() => void exportHook(hook.name)}>
              <DownloadIcon aria-hidden />
              <span>{S.hooks.exportHook}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => setRemoving(hook.name)}>
              <Trash2Icon aria-hidden />
              <span>{S.skills.uninstall}</span>
            </DropdownMenuItem>
          </RowMenu>
        }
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

/**
 * The "Import hook" dialog: the shared chat-or-zip import, with a multi-line source (a whole
 * pasted hooks config block fits), a prompt in which a URL / repo / path source gets an import
 * lead sentence and free text is the lead itself (see hook-import.ts), and the zip going to the
 * hooks archive endpoint of the server the Agent lives on.
 */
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
