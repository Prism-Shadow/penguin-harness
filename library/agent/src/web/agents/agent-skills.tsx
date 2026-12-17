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
 * the Skill's own files read-only (part-files-dialog.tsx); its "More" menu offers Export, the
 * installed directory as a zip (which round-trips through the import), and Uninstall, which
 * confirms first since it deletes the whole directory, local edits included, and says which plugin
 * installed it when one did. Both are member-level, matching the skills routes.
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
import type { SkillMetadataItem } from "@prismshadow/penguin-library-plugin/types";
import { toastSuccess } from "@prismshadow/penguin-ui";
import { DropdownMenuItem, DropdownMenuSeparator } from "@prismshadow/penguin-kit";
import { DownloadIcon, Trash2Icon } from "lucide-react";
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
import { ConfirmDialog, Tip } from "./kit-parts";
import { PartRow, RowMenu, SourceMark } from "./part-row";
import { buildImportPrompt } from "./skill-import-source";
import type { PartRef, PartSource } from "./plugins-subpages";
import {
  type DialogPresenceProps,
  DialogPresence,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";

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

  /** "Export as zip": the shared archive download (archive-download.ts); its progress and any failure show in the download panel. */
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
      <PartRow
        key={`skill:${skill.name}`}
        leading={<SkillTile icon={skill.icon} name={skill.name} />}
        title={<span className="font-mono">{skill.name}</span>}
        onClick={open}
        onBodyClick={cardBodyClick(open)}
        titleTrail={
          source !== undefined && (
            <SourceMark title={source.title} onShow={() => onShowPlugin(source.name)} />
          )
        }
        description={
          // The full description on hover, when the short line is not all of it.
          <Tip
            label={
              skill.description !== localizedShortText(locale, skill) ? skill.description : null
            }
          >
            <span>{localizedShortText(locale, skill)}</span>
          </Tip>
        }
        // The installed copy's version (`YYYY.MM.DD.N`, or the legacy `YYYY-MM-DD.N` on a copy
        // installed before that spelling; empty when the frontmatter carries none), bare like the
        // library card's.
        meta={skill.version || undefined}
        trailing={
          !readOnly && (
            <RowMenu name={skill.name} disabled={busy}>
              <DropdownMenuItem onClick={() => void exportSkill(skill.name)}>
                <DownloadIcon aria-hidden />
                <span>{S.skills.exportSkill}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setRemoving(skill.name)}>
                <Trash2Icon aria-hidden />
                <span>{S.skills.uninstall}</span>
              </DropdownMenuItem>
            </RowMenu>
          )
        }
      />
    );
  };

  // The uninstall confirmation (the shared confirm dialog, same copy as the skill library page).
  const modals = (
    <DialogPresence when={removing}>
      {(name, presence) => {
        const source = sourceOf(name);
        return (
          <ConfirmDialog
            {...presence}
            title={S.skills.uninstallConfirmTitle(name)}
            busy={busy}
            onClose={() => setRemoving(null)}
            onConfirm={() => void confirmRemove()}
            confirmLabel={S.skills.uninstall}
            cancelLabel={S.common.cancel}
          >
            <div className="flex flex-col gap-2">
              <p>{S.skills.uninstallConfirmBody(name, agentName)}</p>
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
