/**
 * Project settings, General: the Project's name (typed, saved by the dialog's Save), its id, and
 * the danger zone that deletes it. The page is the kit's settings page: a field group, then the
 * danger-zone card; Save sits in the dialog's fixed action row.
 */
import { useId, useState, type ReactNode } from "react";
import {
  Button,
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
  Input,
  Spinner,
  useFormDraft,
  useSaving,
} from "@prismshadow/penguin-kit";
import {
  ConfirmDialog,
  SettingsSection,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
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
  const { currentProject, setCurrentProjectId, projects, reloadProjects } = useProject();
  const ids = useId();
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
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** The delete is in flight: the confirmation waits on its button and nothing closes it. */
  const [deleting, setDeleting] = useState(false);

  const saveName = async () => {
    const next = name.trim();
    if (!next || !form.dirty || nameBusy) return;
    setNameBusy(true);
    setNameError(undefined);
    try {
      await form.save(async () => {
        await api.updateProject(projectId, { name: next });
        return next;
      });
      await reloadProjects();
    } catch (e) {
      setNameError(failureNode(e, { what: "a Project could not be renamed" }));
    } finally {
      setNameBusy(false);
    }
  };

  const doDelete = async () => {
    setDeleting(true);
    try {
      const answer = await api.deleteProject(projectId);
      onClose();
      showDeletionLeftovers("project", answer);
      const next = projects.find((p) => p.projectId !== projectId);
      await reloadProjects();
      if (next) setCurrentProjectId(next.projectId);
    } catch (e) {
      toastApiError(e);
    } finally {
      setDeleting(false);
    }
  };

  /**
   * Why the Project cannot be deleted, when it cannot: the default Project, or the last one the
   * account can reach (deleting it would leave no Project to select, and the server refuses it
   * with a 409), so the danger zone says so instead of offering the button.
   */
  const deleteBlocked =
    projectId === "default_project"
      ? S.project.deleteDefaultForbidden
      : projects.length <= 1
        ? S.project.deleteLastForbidden
        : null;

  return (
    <SettingsSection
      {...(isOwner
        ? {
            actions: (
              <Button
                size="sm"
                disabled={nameBusy || !name.trim() || !form.dirty}
                onClick={() => void saveName()}
              >
                {nameBusy && <Spinner />}
                {S.common.save}
              </Button>
            ),
          }
        : {})}
    >
      <FieldGroup>
        <Field data-invalid={nameError !== undefined || undefined}>
          <FieldLabel htmlFor={`${ids}-name`}>{S.project.displayName}</FieldLabel>
          {isOwner ? (
            <Input
              id={`${ids}-name`}
              className="sm:max-w-sm"
              value={name}
              aria-invalid={nameError !== undefined || undefined}
              maxLength={100}
              onChange={(e) => {
                form.setDraft(e.target.value);
                if (nameError) setNameError(undefined);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void saveName();
              }}
            />
          ) : (
            <Input id={`${ids}-name`} className="sm:max-w-sm" value={savedName} readOnly />
          )}
          {nameError !== undefined && <FieldError>{nameError}</FieldError>}
        </Field>
        {/* The id is fixed once the Project exists: shown, not offered as a field. */}
        <Field>
          <FieldTitle>{S.project.projectIdLabel}</FieldTitle>
          <code className="font-mono text-sm text-muted-foreground select-all">{projectId}</code>
        </Field>
      </FieldGroup>

      {isOwner && (
        <Card size="sm">
          <CardHeader>
            <CardTitle>{S.project.deleteProject}</CardTitle>
            <CardDescription>{deleteBlocked ?? S.project.deleteProjectDesc}</CardDescription>
            {deleteBlocked === null && (
              <CardAction>
                <Button size="sm" variant="destructive" onClick={() => setConfirmDelete(true)}>
                  {S.common.delete}
                </Button>
              </CardAction>
            )}
          </CardHeader>
        </Card>
      )}

      {/* Stacked above the settings dialog. */}
      <ConfirmDialog
        open={confirmDelete}
        title={S.project.deleteProject}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void doDelete()}
        confirmLabel={S.common.delete}
        cancelLabel={S.common.cancel}
        busy={deleting}
      >
        {S.project.deleteConfirm}
      </ConfirmDialog>
    </SettingsSection>
  );
}
