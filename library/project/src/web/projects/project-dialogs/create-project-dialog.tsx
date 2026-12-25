import { useId, useState, type ReactNode } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Spinner,
  toast,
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
  focusFirstInvalid,
} from "@prismshadow/penguin-web/internal";
import {
  SemanticIdDetails,
  sayNotCreated,
  useCreateRun,
  useSemanticId,
} from "@prismshadow/penguin-web/internal-hub";
export function CreateProjectDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  /** `away`: the person closed the dialog before the answer came, so nobody goes to the Project. */
  onCreated: (projectId: string, away: boolean) => void;
}) {
  // No draft is kept: the form is mounted only while the dialog is open, so it starts empty.
  return open ? <CreateProjectForm onClose={onClose} onCreated={onCreated} /> : null;
}

export function CreateProjectForm({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  /** `away`: the person closed the dialog before the answer came, so nobody goes to the Project. */
  onCreated: (projectId: string, away: boolean) => void;
}) {
  const { user } = useAuth();
  const { projects, currentProject } = useProject();
  // Non-admin Project ids are forced to have a "<username>-" prefix: the input locks the prefix segment, only the rest is editable.
  const prefix = user && !user.isAdmin ? `${user.userId}-` : "";
  const form = useFormDraft({ name: "", idInput: "" });
  const { name, idInput } = form.draft;
  /** What the server refused about the id (a duplicate, say); cleared by the next edit of it. */
  const [refused, setRefused] = useState<ReactNode>(undefined);
  /** Any other failure of the create. */
  const [failed, setFailed] = useState<ReactNode>(undefined);
  const run = useCreateRun(() => discardUnsaved(form.scope));
  const { busy } = run;
  const askClose = useGuardedClose(onClose, form.scope);
  const requestClose = () => run.leave(askClose, onClose);
  const nameId = useId();

  const suffix = idInput.trim();
  const id = prefix + suffix;
  const ids = useSemanticId({
    typed: idInput,
    name,
    kind: "project",
    // As the box shows them: a member's own, without the prefix.
    taken: projects
      .filter((p) => p.projectId.startsWith(prefix))
      .map((p) => p.projectId.slice(prefix.length)),
  });
  // The id is made from the name. A typed one is checked: a non-admin's
  // suffix segment (the hyphen is a reserved separator, appearing only once at the prefix join),
  // an admin's whole string. On Create (the kit's Forms pattern), then again as it changes.
  const idBroken =
    suffix !== "" &&
    !(prefix
      ? PROJECT_SUFFIX_PATTERN.test(suffix) && id.length <= PROJECT_ID_MAX_LENGTH
      : SEMANTIC_ID_PATTERN.test(id));
  const nameMissing = name.trim() === "" && suffix === "";
  const [submitted, setSubmitted] = useState(false);
  const idCheck =
    submitted && idBroken ? (prefix ? S.project.idPrefixHint : S.project.idHint) : undefined;
  const nameError = submitted && nameMissing ? S.project.nameRequired : undefined;

  const submit = async () => {
    if (busy) return;
    setSubmitted(true);
    if (nameMissing || idBroken) {
      // The field marks itself invalid on this render; put the caret in it.
      focusFirstInvalid();
      return;
    }
    const current = run.start();
    setRefused(undefined);
    setFailed(undefined);
    try {
      const res = await ids.create(
        (made) =>
          api.createProject({
            projectId: prefix + made,
            ...(name.trim() ? { name: name.trim() } : {}),
          }),
        current,
      );
      // Saved: forget the form now, not at unmount. The sidebar switches to the new Project next,
      // and the leave guard would hold that over a form with nothing left unsaved.
      if (!current.left) discardUnsaved(form.scope);
      else toast.success(S.semanticId.createdAnyway(name.trim() || res.project.projectId));
      onCreated(res.project.projectId, current.left);
    } catch (e) {
      if (current.left) {
        sayNotCreated(name.trim() || ids.value, e, "a Project could not be created");
        return;
      }
      (ids.refusesTyped(e) ? setRefused : setFailed)(
        failureNode(e, { what: "a Project could not be created" }),
      );
    } finally {
      run.end(current);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) run.leave(askClose, onClose);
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
            {/* The name is all it takes: the id is made from it, and stands folded away under it. */}
            <Field data-invalid={nameError !== undefined || undefined}>
              <FieldLabel htmlFor={nameId}>{S.project.displayName}</FieldLabel>
              <Input
                id={nameId}
                aria-invalid={nameError !== undefined || undefined}
                {...(nameError !== undefined ? { "aria-describedby": `${nameId}-error` } : {})}
                value={name}
                autoFocus
                disabled={busy}
                onChange={(e) => form.patch({ name: e.target.value })}
              />
              <FieldError id={`${nameId}-error`}>{nameError}</FieldError>
            </Field>
            {/* A Project is not inside a Project: the one this dialog was opened from lends its
                default model to the proposal. A non-admin types only what follows "<username>-". */}
            <SemanticIdDetails
              projectId={currentProject?.projectId ?? null}
              kind="project"
              label={S.project.id}
              hint={prefix ? S.project.idPrefixHint : S.project.idHint}
              value={idInput}
              made={ids.value}
              source={name}
              error={refused ?? idCheck}
              disabled={busy}
              {...(prefix ? { lockedPrefix: prefix } : {})}
              onChange={(next) => {
                form.patch({ idInput: next });
                setRefused(undefined);
              }}
            />
            <FieldError>{failed}</FieldError>
          </FieldGroup>
          <DialogFooter className="mt-2">
            <Button type="button" variant="outline" onClick={requestClose}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />}
              {S.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
