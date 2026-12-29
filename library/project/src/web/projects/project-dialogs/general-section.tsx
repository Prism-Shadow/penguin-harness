import { useLayoutEffect, useState, type ReactNode } from "react";
import {
  Button,
  ConfirmModal,
  discardUnsaved,
  FieldError,
  Input,
  SettingRow,
  useFormDraft,
  useSaving,
} from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  showDeletionLeftovers,
  toastApiError,
  projectDisplayName,
  useProject,
  failureNode,
} from "@prismshadow/penguin-web/internal";
import { PROJECT_SETTINGS_SCOPE } from "./shared";
export function GeneralSection({
  projectId,
  isOwner,
  onClose,
}: {
  projectId: string;
  isOwner: boolean;
  onClose: () => void;
}) {
  const { currentProject, projects, reloadProjects } = useProject();
  /** The saved display name, with the same id fallback the switcher shows. */
  const savedName = currentProject ? projectDisplayName(currentProject) : "";
  /** Display-name edit buffer (owner only); saving is explicit, so it stays dirty until Save. */
  const form = useFormDraft(savedName, {
    scope: PROJECT_SETTINGS_SCOPE,
    normalize: (value) => value.trim(),
  });
  const name = form.draft;
  const [nameBusy, setNameBusy] = useState(false);
  useSaving(nameBusy, PROJECT_SETTINGS_SCOPE);
  const [nameError, setNameError] = useState<ReactNode>(undefined);
  const [deletion, setDeletion] = useState<"closed" | "confirm" | "pending" | "done">("closed");

  const saveName = async () => {
    const next = name.trim();
    if (!next || !form.dirty || nameBusy) return;
    setNameBusy(true);
    setNameError(undefined);
    try {
      await api.updateProject(projectId, { name: next });
      // A refreshed baseline preserves edits typed while the request was in flight.
      await reloadProjects();
    } catch (e) {
      setNameError(failureNode(e, { what: "a Project could not be renamed" }));
    } finally {
      setNameBusy(false);
    }
  };

  // Only the editing instance that received the result may leave its own dialog.
  useLayoutEffect(() => {
    if (deletion !== "done") return;
    discardUnsaved(form.scope);
    onClose();
  }, [deletion]);

  const doDelete = async () => {
    setDeletion("pending");
    try {
      const answer = await api.deleteProject(projectId);
      setDeletion("done");
      showDeletionLeftovers("project", answer);
      void reloadProjects().catch(toastApiError);
    } catch (e) {
      setDeletion("confirm");
      toastApiError(e);
    }
  };

  return (
    <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
      <SettingRow title={S.project.displayName}>
        {isOwner ? (
          <div className="flex flex-col items-end gap-1">
            <div className="flex items-stretch gap-2">
              {/* The width sits on a box around the field: the control's own `w-full` outranks
                  a width passed to it, and a field as wide as the row leaves the button
                  beside it no room. Narrower on a phone, where the row's title needs the room. */}
              <div className="w-32 sm:w-44">
                <Input
                  size="sm"
                  aria-label={S.project.displayName}
                  value={name}
                  invalid={Boolean(nameError)}
                  maxLength={100}
                  onChange={(e) => {
                    form.setDraft(e.target.value);
                    if (nameError) setNameError(undefined);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void saveName();
                  }}
                />
              </div>
              <Button
                size="sm"
                disabled={nameBusy || !name.trim() || !form.dirty}
                onClick={() => void saveName()}
              >
                {S.common.save}
              </Button>
            </div>
            {nameError !== undefined && <FieldError>{nameError}</FieldError>}
          </div>
        ) : (
          <span className="text-sm">{savedName}</span>
        )}
      </SettingRow>
      <SettingRow title={S.project.projectIdLabel}>
        <span className="font-mono text-xs text-gray-400">{projectId}</span>
      </SettingRow>
      {isOwner &&
        (projectId === "default_project" ? (
          <SettingRow
            title={S.project.deleteProject}
            description={S.project.deleteDefaultForbidden}
          />
        ) : projects.length <= 1 ? (
          // Last accessible Project: deleting it would leave the account with no Project to
          // select (the page would get stuck on the skeleton screen), so the entry point is
          // hidden outright, matching the server's 409 rejection.
          <SettingRow title={S.project.deleteProject} description={S.project.deleteLastForbidden} />
        ) : (
          <SettingRow title={S.project.deleteProject} description={S.project.deleteProjectDesc}>
            <Button
              size="sm"
              variant="danger"
              disabled={nameBusy}
              onClick={() => setDeletion("confirm")}
            >
              {S.common.delete}
            </Button>
          </SettingRow>
        ))}

      {/* Delete confirmation (shared ConfirmModal, stacked above the settings dialog). */}
      <ConfirmModal
        busy={deletion === "pending"}
        open={deletion !== "closed"}
        title={S.project.deleteProject}
        onClose={() => {
          if (deletion === "confirm") setDeletion("closed");
        }}
        onConfirm={() => void doDelete()}
        confirmLabel={S.common.delete}
        cancelLabel={S.common.cancel}
      >
        <p className="text-sm text-gray-600 dark:text-gray-300">{S.project.deleteConfirm}</p>
      </ConfirmModal>
    </div>
  );
}
