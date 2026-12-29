/** The questions before an Agent's API goes off or opens to everyone, and before a key is deleted. */
import type { AgentApiKeyInfo, AgentApiResponse } from "@prismshadow/penguin-server/api";
import * as api from "@prismshadow/penguin-web/internal";
import { S, toastApiError } from "@prismshadow/penguin-web/internal";
import { ConfirmDialog } from "./kit-parts";

interface Place {
  projectId: string;
  agentId: string;
  /** The machine the Agent lives on, where it is written; null for this server. */
  machineId?: string | null;
  onClose: () => void;
}

interface SwitchConfirmProps extends Place {
  open: boolean;
  onWriting: () => void;
  /** What the server stored, or the failure. */
  onSettled: (outcome: AgentApiResponse | { error: unknown }) => void;
}

const switchConfirm = (
  { open, projectId, agentId, machineId = null, onClose, onWriting, onSettled }: SwitchConfirmProps,
  patch: { enabled: false } | { open: true },
  words: { title: string; body: string; confirm: string },
) => (
  <ConfirmDialog
    open={open}
    title={words.title}
    onClose={onClose}
    onConfirm={() => {
      onClose();
      onWriting();
      api
        .putAgentApi(projectId, agentId, patch, machineId)
        .then(onSettled, (error: unknown) => onSettled({ error }));
    }}
    confirmLabel={words.confirm}
  >
    <p>{words.body}</p>
  </ConfirmDialog>
);

/** Programs that use the API are refused from then on. */
export const AgentApiOffConfirm = (props: SwitchConfirmProps) =>
  switchConfirm(
    props,
    { enabled: false },
    { title: S.agent.apiOffTitle, body: S.agent.apiOffBody, confirm: S.agent.apiOff },
  );

/** Whatever reaches the server may then talk to the Agent, on the Project's models and credentials. */
export const KeylessOnConfirm = (props: SwitchConfirmProps) =>
  switchConfirm(
    props,
    { open: true },
    { title: S.agent.apiOpenTitle, body: S.agent.apiOpenBody, confirm: S.agent.apiOpenConfirm },
  );

export function DeleteKeyConfirm({
  record,
  projectId,
  agentId,
  machineId = null,
  onClose,
  onDeleted,
}: Place & {
  /** The key in question; null keeps the dialog closed. */
  record: AgentApiKeyInfo | null;
  onDeleted: (keyId: string) => void;
}) {
  return (
    <ConfirmDialog
      open={record !== null}
      title={S.agent.apiDeleteKey}
      onClose={onClose}
      onConfirm={() => {
        if (record === null) return;
        onClose();
        api.deleteAgentApiKey(projectId, agentId, record.keyId, machineId).then(
          () => onDeleted(record.keyId),
          (error: unknown) => toastApiError(error),
        );
      }}
      confirmLabel={S.common.delete}
    >
      <p>{record !== null ? S.agent.apiDeleteKeyBody(record.name) : ""}</p>
    </ConfirmDialog>
  );
}
