/**
 * Who an Agent is: its picture, which is written as it is chosen, and its name and description, a
 * form that only Save writes. Closing it with typed words in it asks first.
 */
import { useId } from "react";
import type { AgentConfigDto } from "@prismshadow/penguin-library-agent/types";
import { Field, FieldGroup, FieldLabel, Input, Textarea } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { AgentAvatarField } from "./agent-avatar-field";
import { FormDialog, useDialogForm } from "./agent-forms";
import type { SaveConfig } from "./agent-runtime";

interface ProfileDraft {
  name: string;
  description: string;
}

const draftOf = (config: AgentConfigDto): ProfileDraft => ({
  name: config.name ?? "",
  description: config.description ?? "",
});

/** What Save sends: both texts trimmed. */
const trimmed = (draft: ProfileDraft): ProfileDraft => ({
  name: draft.name.trim(),
  description: draft.description.trim(),
});

export function AgentProfileDialog({
  config,
  projectId,
  agentId,
  machineId,
  picture,
  onAvatarChanged,
  onSave,
  onClose,
  ...presence
}: {
  config: AgentConfigDto;
  projectId: string;
  agentId: string;
  machineId: string | null;
  picture: string | undefined;
  /** The picture was written: the list it is looked up in is read again. */
  onAvatarChanged: () => Promise<void>;
  onSave: SaveConfig;
  onClose: () => void;
  open: boolean;
  onOpenChangeComplete: (open: boolean) => void;
}) {
  const id = useId();
  const at = useDialogForm(draftOf(config), onClose, trimmed);
  const { form, busy } = at;

  const submit = () => {
    const draft = trimmed(form.draft);
    const stored = trimmed(form.baseline);
    const changed = {
      ...(draft.name !== stored.name ? { name: draft.name } : {}),
      ...(draft.description !== stored.description ? { description: draft.description } : {}),
    };
    void at.run(async () => (await onSave({ config: changed })) !== null);
  };

  return (
    <FormDialog
      {...presence}
      at={at}
      title={S.agent.home.edit}
      submitLabel={S.common.save}
      submitDisabled={!form.dirty}
      onSubmit={submit}
    >
      <FieldGroup>
        <AgentAvatarField
          projectId={projectId}
          agentId={agentId}
          machineId={machineId}
          picture={picture}
          onChanged={onAvatarChanged}
        />
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>{S.common.name}</FieldLabel>
          <Input
            id={`${id}-name`}
            value={form.draft.name}
            disabled={busy}
            onChange={(e) => form.patch({ name: e.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-description`}>{S.agent.description}</FieldLabel>
          <Textarea
            id={`${id}-description`}
            rows={3}
            value={form.draft.description}
            disabled={busy}
            onChange={(e) => form.patch({ description: e.target.value })}
          />
        </Field>
      </FieldGroup>
    </FormDialog>
  );
}
