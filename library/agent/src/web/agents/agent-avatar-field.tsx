/**
 * An Agent's own picture in its profile dialog. It is written as the crop is confirmed, not with
 * the form's Save, so the text typed beside it stays as it is. After a write the Agents list is
 * read again, which every place that draws the picture looks it up in.
 */
import { useState } from "react";

import { AgentAvatar, FieldLegend, FieldSet, toast } from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import { AvatarPicker, S, toastApiError } from "@prismshadow/penguin-web/internal";
/** In the field and in the page's header. */
export const AGENT_AVATAR_PREVIEW_SIZE = "lg" as const;

export function AgentAvatarField({
  projectId,
  agentId,
  machineId,
  picture,
  onChanged,
}: {
  projectId: string;
  agentId: string;
  /** The machine the Agent lives on; null for this server. */
  machineId: string | null;
  /** The Agent's own picture as a URL; undefined draws the default, and holds Restore default. */
  picture: string | undefined;
  /** A write landed: reads again the Agent list the picture is looked up in. */
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  const save = async (avatar: string | null): Promise<void> => {
    try {
      await api.putAgentAvatar(projectId, agentId, avatar, machineId);
    } catch (e) {
      toastApiError(e);
      return;
    }
    toast.success(S.common.saved);
    await onChanged();
  };

  return (
    // A fieldset names the group for assistive technology, so the preview and both controls are
    // read as the avatar's. The picker's buttons wrap within their own group beside the preview
    // where a phone-width column cannot hold them on one line, each keeping its label whole.
    <FieldSet className="min-w-0 gap-2">
      <FieldLegend variant="label">{S.profile.avatar}</FieldLegend>
      <div className="flex items-center gap-3">
        <AgentAvatar id={agentId} size={AGENT_AVATAR_PREVIEW_SIZE} src={picture} />
        <AvatarPicker
          hasPicture={picture !== undefined}
          busy={busy}
          run={run}
          save={save}
          onError={(message) => {
            if (message !== null) toast.error(message);
          }}
        />
      </div>
    </FieldSet>
  );
}
