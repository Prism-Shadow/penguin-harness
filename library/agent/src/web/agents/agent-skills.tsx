/**
 * The Skills of an Agent: a row each with its export and uninstall, and the import dialog. The
 * files under agent_state/skills/<name>/ are the truth, so the lists are read again after every
 * change.
 */
import { useState } from "react";
import type { ReactNode } from "react";
import type { SkillMetadataItem } from "@prismshadow/penguin-library-plugin/types";
import { toast } from "@prismshadow/penguin-kit";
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
import { PartRow, RowMenu, SourceMark, partMenu } from "./part-row";
import { buildImportPrompt } from "./skill-import-source";
import type { PartRef, PartSource } from "./plugins-subpages";
import {
  type DialogPresenceProps,
  DialogPresence,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** The rows and the one uninstall confirmation they share. */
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
      toast.success(
        `${S.skills.uninstalledToast(removing, agentName)}${S.agent.takesEffectSuffix}`,
      );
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
            <SourceMark source={source} onShow={() => onShowPlugin(source.name)} />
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
        getItems={() =>
          readOnly || busy
            ? []
            : partMenu({
                onExport: { label: S.skills.exportSkill, run: () => void exportSkill(skill.name) },
                onUninstall: () => setRemoving(skill.name),
              })
        }
        trailing={!readOnly && <RowMenu name={skill.name} disabled={busy} />}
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

/** A chat in which this Agent reviews and installs a Skill (skill-import-source.ts), or a zip. */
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
