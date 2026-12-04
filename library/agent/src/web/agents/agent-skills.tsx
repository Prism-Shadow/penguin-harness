/**
 * The Skills of one Agent on its settings page's Plugins tab, Skills sub-page (plugins-tab.tsx):
 * the row each installed Skill shows, with its uninstall, and the "Import skill" dialog. The
 * files under agent_state/skills/<name>/ are the single source of truth, so the tab reads its
 * lists again after every change rather than trusting what it shows.
 *
 * A row leads with the icon of the plugin the Skill came from (the book glyph when it has none),
 * then the name — followed, for a Skill a plugin installed, by the puzzle mark that names the
 * plugin and points at its row on the Plugins sub-page — the localized short description and the
 * version. The name, and a click anywhere else on the row that is not one of its controls, opens
 * the Skill's own files read-only (part-files-dialog.tsx); its actions
 * export the installed directory as a zip (which round-trips through the import) and uninstall
 * it, which confirms first since it deletes the whole directory, local edits included, and says
 * which plugin installed it when one did. Both are member-level, matching the skills routes.
 *
 * The "Import skill" dialog is the shared chat-or-zip import (chat-or-zip-import-dialog.tsx, the
 * hook and workbench imports' too) with two paths: the recommended chat install (a source field
 * accepting a web page / repo URL / local path / foreign install command — see
 * skill-import-source.ts — whose generated review-then-install prompt can be copied or prefilled
 * into a new chat with this Agent) and a zip upload posted base64 to the archive endpoint (409
 * skill_exists asks before overwriting).
 */
import { useState } from "react";
import type { ReactNode } from "react";
import type { SkillMetadataItem } from "@prismshadow/penguin-server/api";
import { DownloadIcon, GlyphAction, ICONS, ListRow } from "@prismshadow/penguin-ui";
import { Trash2Icon } from "@prismshadow/penguin-ui/icons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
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
  localizedShortText,
  downloadArchive,
  toastApiError,
  cardBodyClick,
} from "@prismshadow/penguin-web/internal";
import { SkillTile } from "@prismshadow/penguin-web/internal-hub";
import { ChatOrZipImportDialog } from "./chat-or-zip-import-dialog";
import { buildImportPrompt } from "./skill-import-source";
import type { PartRef, PartSource } from "./plugins-subpages";

/**
 * The rows of an Agent's Skills and the one uninstall confirmation they share. `agentName` names
 * the Agent in the confirmation and the toast; `onChanged` reads the tab's lists again after an
 * uninstall; `sourceOf` names the plugin a Skill came from, which `onShowPlugin` points at.
 */
export function useSkillRows({
  readOnly = false,
  agentId,
  agentName,
  onChanged,
  sourceOf,
  onOpenFiles,
  onShowPlugin,
}: {
  readOnly?: boolean;
  agentId: string;
  agentName: string;
  onChanged: () => Promise<void>;
  /** The plugin that installed a Skill, by its name; undefined for the user's own. */
  sourceOf: (name: string) => PartSource | undefined;
  /** Opens a part's own files: the row's body, and its name for the keyboard. */
  onOpenFiles: (part: PartRef) => void;
  /** Shows the plugin a part came from on the Plugins sub-page: its row marked, no detail opened. */
  onShowPlugin: (plugin: string) => void;
}): { row: (skill: SkillMetadataItem) => ReactNode; modals: ReactNode } {
  const { locale } = useLocale();
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  /** The machine the Agent lives on (null: this server). */
  const machineId = useAgentLocation();
  const [busy, setBusy] = useState(false);
  // Skill name pending uninstall confirmation (non-null shows the confirm modal).
  const [removing, setRemoving] = useState<string | null>(null);

  /** "Export as zip": the shared archive download (archive-download.ts); a failure surfaces as a toast. */
  const exportSkill = async (name: string) => {
    if (!projectId) return;
    try {
      await downloadArchive(api.agentSkillArchiveUrl(projectId, agentId, name, machineId), name);
    } catch (e) {
      toastApiError(e);
    }
  };

  /** Confirm modal's "Confirm": uninstall, then always re-read the lists from disk. */
  const confirmRemove = async () => {
    if (!projectId || removing === null) return;
    setBusy(true);
    try {
      await api.removeAgentSkill(projectId, agentId, removing, machineId);
      toastSuccess(`${S.skills.uninstalledToast(removing, agentName)}${S.agent.takesEffectSuffix}`);
      await onChanged();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  };

  const row = (skill: SkillMetadataItem) => {
    const source = sourceOf(skill.name);
    const open = () => onOpenFiles({ kind: "skill", name: skill.name, title: skill.name });
    return (
      <ListRow
        key={`skill:${skill.name}`}
        as="li"
        leading={<SkillTile icon={skill.icon} name={skill.name} />}
        title={
          <span className="font-mono text-[length:var(--ui-text-code-size)] font-semibold">
            {skill.name}
          </span>
        }
        onClick={open}
        onBodyClick={cardBodyClick(open)}
        titleTrail={
          source !== undefined && (
            <GlyphAction
              glyph={ICONS.puzzle}
              label={S.agentPlugins.partSource(source.title)}
              onClick={() => onShowPlugin(source.name)}
            />
          )
        }
        description={
          <span
            data-tooltip={skill.description}
            data-tooltip-content="text"
            data-tooltip-extra={skill.description !== localizedShortText(locale, skill)}
          >
            {localizedShortText(locale, skill)}
          </span>
        }
        // The installed copy's version (`YYYY.MM.DD.N`, or the legacy `YYYY-MM-DD.N` on a copy
        // installed before that spelling; empty when the frontmatter carries none), bare like the
        // library card's.
        meta={skill.version || undefined}
        trailing={
          !readOnly && (
            <>
              <IconButton
                label={`${S.skills.exportSkill} ${skill.name}`}
                title={S.skills.exportSkill}
                disabled={busy}
                onClick={() => void exportSkill(skill.name)}
              >
                <DownloadIcon size={ICON_SIZE.iconButton} />
              </IconButton>
              <IconButton
                variant="danger"
                label={`${S.skills.uninstall} ${skill.name}`}
                title={S.skills.uninstall}
                disabled={busy}
                onClick={() => setRemoving(skill.name)}
              >
                <Trash2Icon size={ICON_SIZE.iconButton} />
              </IconButton>
            </>
          )
        }
      />
    );
  };

  /** The plugin the Skill being uninstalled came from: the confirmation says where to get it back. */
  const removingSource = removing !== null ? sourceOf(removing) : undefined;
  // The uninstall confirmation (shared AlertDialog, same copy as the skill library page).
  const modals = (
    <AlertDialog open={removing !== null} onClose={() => setRemoving(null)}>
      <AlertDialogContent title={removing !== null ? S.skills.uninstallConfirmTitle(removing) : ""}>
        <AlertDialogBody>
          <div className="space-y-2 text-sm text-fg-muted">
            <p>{removing !== null ? S.skills.uninstallConfirmBody(removing, agentName) : ""}</p>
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
 * The "Import skill" dialog: the shared chat-or-zip import, whose prompt tailors its lead
 * sentence to the source kind (URL / repo / path / command / reference — see
 * skill-import-source.ts), and whose zip goes to the Skills archive endpoint of the server the
 * Agent lives on.
 */
export function SkillImportDialog({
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
      title={S.skills.importSkill}
      strings={S.skills}
      buildPrompt={buildImportPrompt}
      agentId={agentId}
      accept=".zip"
      upload={(body) => api.installAgentSkillArchive(projectId, agentId, body, machineId)}
      conflictCode="skill_exists"
      onClose={onClose}
      onImported={onImported}
    />
  );
}
