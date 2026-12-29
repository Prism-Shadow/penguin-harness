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
  discardUnsaved,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-kit";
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
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (projectId: string) => void;
}) {
  const { user } = useAuth();
  const { currentProject } = useProject();
  // A non-admin's Project ids start with "<username>-", which the box locks.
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
  // For a non-admin the part after the prefix is checked, which has no hyphen of its own.
  const idBroken =
    suffix !== "" &&
    !(prefix
      ? PROJECT_SUFFIX_PATTERN.test(suffix) && id.length <= PROJECT_ID_MAX_LENGTH
      : SEMANTIC_ID_PATTERN.test(id));
  const idHint = prefix ? S.project.idPrefixHint : S.project.idHint;
  const valid = suffix !== "" && !idBroken;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setRefused(undefined);
    try {
      const res = await api.createProject({
        projectId: id,
        ...(name.trim() ? { name: name.trim() } : {}),
      });
      // Now, not at unmount: the switch to the new Project comes first, and would be held.
      discardUnsaved(form.scope);
      onCreated(res.project.projectId);
    } catch (e) {
      setRefused(failureNode(e, { what: "a Project could not be created" }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && requestClose()}>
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
            <Field>
              <FieldLabel htmlFor={nameId}>{S.project.displayName}</FieldLabel>
              <Input
                id={nameId}
                value={name}
                autoFocus
                disabled={busy}
                onChange={(e) => form.patch({ name: e.target.value })}
              />
              <FieldDescription>{S.project.displayNameHint}</FieldDescription>
            </Field>
            {/* The Project open now lends its default model to the proposal. */}
            <SemanticIdField
              projectId={currentProject?.projectId ?? null}
              kind="project"
              label={S.project.id}
              hint={idHint}
              value={idInput}
              source={name}
              error={refused ?? (idBroken ? idHint : undefined)}
              disabled={busy}
              {...(prefix ? { lockedPrefix: prefix } : {})}
              onChange={(next) => {
                form.patch({ idInput: next });
                setRefused(undefined);
              }}
            />
          </FieldGroup>
          <DialogFooter className="mt-2">
            <Button type="button" variant="outline" disabled={busy} onClick={requestClose}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={!valid || busy}>
              {busy && <Spinner />}
              {S.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
