import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  Button,
  Input,
  Modal,
  discardUnsaved,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-ui";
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

export function CreateProjectDialog({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const { currentProject, reloadProjects, setCurrentProjectId } = useProject();
  // Non-admin Project ids are forced to have a "<username>-" prefix: the input locks the prefix segment, only the rest is editable.
  const prefix = user && !user.isAdmin ? `${user.userId}-` : "";
  const form = useFormDraft({ name: "", idInput: "" });
  const { name, idInput } = form.draft;
  /** What the server refused about the id (a duplicate, say); cleared by the next edit of it. */
  const [refused, setRefused] = useState<ReactNode>(undefined);
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });

  const suffix = idInput.trim();
  const id = prefix + suffix;
  // The id is the only validated field. Non-admin: the suffix segment (the hyphen is a reserved
  // separator, appearing only once at the prefix join); admin: the whole string. A broken id is
  // said under the field as it is typed; an empty one is only marked required.
  const idBroken =
    suffix !== "" &&
    !(prefix
      ? PROJECT_SUFFIX_PATTERN.test(suffix) && id.length <= PROJECT_ID_MAX_LENGTH
      : SEMANTIC_ID_PATTERN.test(id));
  const valid = suffix !== "" && !idBroken;

  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setRefused(undefined);
    try {
      await api.createProject({
        projectId: id,
        ...(name.trim() ? { name: name.trim() } : {}),
      });
    } catch (e) {
      setRefused(failureNode(e, { what: "a Project could not be created" }));
      setBusy(false);
      return;
    }
    // The POST saved the draft. Back during the list read must not ask to discard it.
    form.adopt(form.draft);
    try {
      await reloadProjects();
      if (active.current) setCurrentProjectId(id);
    } catch (e) {
      api.toastApiError(e);
    } finally {
      if (active.current) {
        discardUnsaved(form.scope);
        onClose();
      }
    }
  };

  return (
    <Modal
      open
      title={S.project.createTitle}
      onClose={requestClose}
      footer={
        <>
          <Button size="sm" disabled={busy} onClick={requestClose}>
            {S.common.cancel}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!form.dirty || !valid || busy}
            onClick={() => void submit()}
          >
            {S.common.create}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {/* The name comes first and the id is derived from it: an id is the harder half to
            invent, and naming the thing is where anyone starts anyway. */}
        <Input
          label={S.project.displayName}
          hint={S.project.displayNameHint}
          size="sm"
          value={name}
          autoFocus
          disabled={busy}
          onChange={(e) => form.patch({ name: e.target.value })}
        />
        {/* A Project is not inside a Project: the one this dialog was opened from lends its
            default model to the proposal. A non-admin types only what follows "<username>-". */}
        <SemanticIdField
          projectId={currentProject?.projectId ?? null}
          kind="project"
          label={S.project.id}
          hint={prefix ? S.project.idPrefixHint : S.project.idHint}
          value={idInput}
          source={name}
          error={
            refused ?? (idBroken ? (prefix ? S.project.idPrefixHint : S.project.idHint) : undefined)
          }
          disabled={busy}
          {...(prefix ? { lockedPrefix: prefix } : {})}
          onChange={(next) => {
            form.patch({ idInput: next });
            setRefused(undefined);
          }}
        />
      </div>
    </Modal>
  );
}
