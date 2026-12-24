/**
 * Who an Agent is: its picture, which is written as it is chosen, and its name and description, a
 * form that only Save writes. Closing it with typed words in it asks first.
 */
import { useId, useState } from "react";
import type { AgentConfigDto } from "@prismshadow/penguin-library-agent/types";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  Spinner,
  Textarea,
} from "@prismshadow/penguin-kit";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { AgentAvatarField } from "./agent-avatar-field";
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
  const form = useFormDraft(draftOf(config), { normalize: trimmed });
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });

  const submit = async () => {
    const draft = trimmed(form.draft);
    const stored = trimmed(form.baseline);
    setBusy(true);
    try {
      const res = await onSave({
        config: {
          ...(draft.name !== stored.name ? { name: draft.name } : {}),
          ...(draft.description !== stored.description ? { description: draft.description } : {}),
        },
      });
      if (res !== null) onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      {...presence}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{S.agent.home.edit}</DialogTitle>
        </DialogHeader>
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
        <DialogFooter>
          <Button variant="outline" onClick={requestClose}>
            {S.common.cancel}
          </Button>
          <Button disabled={!form.dirty || busy} onClick={() => void submit()}>
            {busy && <Spinner />}
            {S.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
