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
 * `user_prompt` — wrapping under the name), its localized description below, then the version,
 * export and uninstall. The name, and a click anywhere else on the row that is not one of its
 * controls, opens the package's own files read-only (part-files-dialog.tsx). Export downloads the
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
import type { HookItem } from "@prismshadow/penguin-server/api";
import { DownloadIcon, GlyphAction, ICONS, ListRow } from "@prismshadow/penguin-ui";
import { Trash2Icon } from "@prismshadow/penguin-ui/icons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  Badge,
  ICON_SIZE,
  IconButton,
  toastSuccess,
} from "@prismshadow/penguin-ui/primitives";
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

  /** "Export as zip": the shared archive download (archive-download.ts); a failure surfaces as a toast. */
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
      <ListRow
        key={`hook:${hook.name}`}
        as="li"
        leading={<SkillTile icon={hook.icon} name={hook.name} fallback={ICONS.fishHook} />}
        title={
          <span className="font-mono text-[length:var(--ui-text-code-size)] font-semibold">
            {hook.name}
          </span>
        }
        onClick={open}
        onBodyClick={cardBodyClick(open)}
        // The plugin's mark, then the hook points it answers at: bare point names that wrap
        // under the name rather than truncating.
        titleTrail={
          <>
            {source !== undefined && (
              <GlyphAction
                glyph={ICONS.puzzle}
                label={S.agentPlugins.partSource(source.title)}
                onClick={() => onShowPlugin(source.name)}
              />
            )}
            {hook.events.map((event) => (
              <Badge key={event}>{event}</Badge>
            ))}
          </>
        }
        description={description}
        meta={hook.version || undefined}
        trailing={
          <>
            <IconButton
              label={`${S.hooks.exportHook} ${hook.name}`}
              title={S.hooks.exportHook}
              disabled={busy}
              onClick={() => void exportHook(hook.name)}
            >
              <DownloadIcon size={ICON_SIZE.iconButton} />
            </IconButton>
            <IconButton
              variant="danger"
              label={`${S.skills.uninstall} ${hook.name}`}
              title={S.skills.uninstall}
              disabled={busy}
              onClick={() => setRemoving(hook.name)}
            >
              <Trash2Icon size={ICON_SIZE.iconButton} />
            </IconButton>
          </>
        }
      />
    );
  };

  /** The plugin the package being uninstalled came from: the confirmation says where to get it back. */
  const removingSource = removing !== null ? sourceOf(removing) : undefined;
  // The uninstall confirmation (shared AlertDialog, the Skill rows' pattern).
  const modals = (
    <AlertDialog open={removing !== null} onClose={() => setRemoving(null)}>
      <AlertDialogContent title={removing !== null ? S.hooks.uninstallConfirmTitle(removing) : ""}>
        <AlertDialogBody>
          <div className="space-y-2 text-sm text-fg-muted">
            <p>{removing !== null ? S.hooks.uninstallConfirmBody(removing, agentName) : ""}</p>
            {removingSource !== undefined && (
              <p>{S.agentPlugins.partFromPluginNote(removingSource.title)}</p>
            )}
          </div>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} onClick={() => setRemoving(null)}>
            {S.common.cancel}
          </AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={() => void confirmRemove()}>
            {S.skills.uninstall}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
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
}: {
  projectId: string;
  agentId: string;
  onClose: () => void;
  /** A zip landed: the sub-page closes the dialog and reads the lists again. */
  onImported: () => void;
}) {
  const machineId = useAgentLocation();
  return (
    <ChatOrZipImportDialog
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
