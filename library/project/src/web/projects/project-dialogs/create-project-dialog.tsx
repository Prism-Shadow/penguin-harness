import { useId, useState, type ReactNode } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
  Spinner,
} from "@prismshadow/penguin-kit";
import { discardUnsaved, useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  PROJECT_ID_MAX_LENGTH,
  PROJECT_SUFFIX_PATTERN,
  SEMANTIC_ID_PATTERN,
  useProject,
  useAuth,
  failureNode,
} from "@prismshadow/penguin-web/internal";
import { SemanticIdField } from "@prismshadow/penguin-web/internal-hub";
export function CreateProjectDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (projectId: string) => void;
}) {
  // No draft is kept: the form is mounted only while the dialog is open, so it starts empty.
  return open ? <CreateProjectForm onClose={onClose} onCreated={onCreated} /> : null;
}

export function CreateProjectForm({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (projectId: string) => void;
}) {
  const { user } = useAuth();
  const { currentProject } = useProject();
  // Non-admin Project ids are forced to have a "<username>-" prefix: the input locks the prefix segment, only the rest is editable.
  const prefix = user && !user.isAdmin ? `${user.userId}-` : "";
  const form = useFormDraft({ name: "", idInput: "" });
  const { name, idInput } = form.draft;
  /** What the server refused about the id (a duplicate, say); cleared by the next edit of it. */
  const [refused, setRefused] = useState<ReactNode>(undefined);
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const nameId = useId();

  const suffix = idInput.trim();
  const id = prefix + suffix;
  // The id is the only validated field. Non-admin: the suffix segment (the hyphen is a reserved
  // separator, appearing only once at the prefix join); admin: the whole string. It is checked
  // on Create (the kit's Forms pattern), then again as it changes.
  const idBroken =
    suffix !== "" &&
    !(prefix
      ? PROJECT_SUFFIX_PATTERN.test(suffix) && id.length <= PROJECT_ID_MAX_LENGTH
      : SEMANTIC_ID_PATTERN.test(id));
  const valid = suffix !== "" && !idBroken;
  const [submitted, setSubmitted] = useState(false);
  const idCheck = !submitted
    ? undefined
    : suffix === ""
      ? S.project.idRequired
      : idBroken
        ? prefix
          ? S.project.idPrefixHint
          : S.project.idHint
        : undefined;

  const submit = async () => {
    if (busy) return;
    setSubmitted(true);
    if (!valid) {
      // The id field marks itself invalid on this render; put the caret in it.
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>('[data-slot="dialog-content"] [aria-invalid="true"]')
          ?.focus(),
      );
      return;
    }
    setBusy(true);
    setRefused(undefined);
    try {
      const res = await api.createProject({
        projectId: id,
        ...(name.trim() ? { name: name.trim() } : {}),
      });
      // Saved: forget the form now, not at unmount. The sidebar switches to the new Project next,
      // and the leave guard would hold that over a form with nothing left unsaved.
      discardUnsaved(form.scope);
      onCreated(res.project.projectId);
    } catch (e) {
      setRefused(failureNode(e, { what: "a Project could not be created" }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.project.createTitle}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <FieldGroup className="gap-4">
            {/* The name comes first and the id is derived from it: an id is the harder half to
                invent, and naming the thing is where anyone starts anyway. */}
            <Field>
              <FieldLabel htmlFor={nameId} optional>
                {S.project.displayName}
              </FieldLabel>
              <Input
                id={nameId}
                aria-describedby={`${nameId}-hint`}
                value={name}
                autoFocus
                disabled={busy}
                onChange={(e) => form.patch({ name: e.target.value })}
              />
              <FieldDescription id={`${nameId}-hint`}>{S.project.displayNameHint}</FieldDescription>
            </Field>
            {/* A Project is not inside a Project: the one this dialog was opened from lends its
                default model to the proposal. A non-admin types only what follows "<username>-". */}
            <SemanticIdField
              projectId={currentProject?.projectId ?? null}
              kind="project"
              label={S.project.id}
              hint={prefix ? S.project.idPrefixHint : S.project.idHint}
              value={idInput}
              source={name}
              error={refused ?? idCheck}
              disabled={busy}
              {...(prefix ? { lockedPrefix: prefix } : {})}
              onChange={(next) => {
                form.patch({ idInput: next });
                setRefused(undefined);
              }}
            />
          </FieldGroup>
          <DialogFooter className="mt-6">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={requestClose}
            >
              {S.common.cancel}
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {busy && <Spinner />}
              {S.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
