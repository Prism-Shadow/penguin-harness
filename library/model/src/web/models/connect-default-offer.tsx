/**
 * Ask before switching away from another group. Accepting a provider bundle sets the chat
 * model and switches available voice and web tools to the same group. Declining leaves both choices intact.
 * A refused write is a toast and leaves the question open, so it can be retried or declined.
 *
 * Both models are named from the table the page holds: the server only offers a row the table
 * held before the key landed, and the current default names a row of that table too.
 */
import { useState } from "react";
import type { DefaultModelOffer, ModelRefDto } from "@prismshadow/penguin-server/api";
import { providerInfo } from "../../model-catalog/index";
import { ConfirmModal, toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { S } from "@prismshadow/penguin-web/internal";
import { toastApiError } from "@prismshadow/penguin-web-plugin";
import { setPinnedBalance } from "./balance";
/** A row as far as naming it goes. */
interface NamedRow {
  provider: string;
  modelId: string;
  displayName?: string | undefined;
}

const groupLabel = (provider: string): string => providerInfo(provider)?.label ?? provider;

function displayName(ref: ModelRefDto, rows: readonly NamedRow[]): string {
  const row = rows.find((r) => r.provider === ref.provider && r.modelId === ref.modelId);
  return row?.displayName?.trim() || ref.modelId;
}

export function ConnectDefaultOfferConfirm({
  projectId,
  offer,
  rows,
  onClose,
  onAccepted,
}: {
  projectId: string;
  offer: DefaultModelOffer;
  rows: readonly NamedRow[];
  onClose: () => void;
  /** The default now stored: the page's pointer, and whatever follows it (a draft chat's model pick). */
  onAccepted: (ref: ModelRefDto) => void;
}) {
  const [busy, setBusy] = useState(false);
  const group = groupLabel(offer.model.provider);
  const model = S.models.modelInGroup(displayName(offer.model, rows), group);
  const { current } = offer;
  const provider = providerInfo(offer.model.provider);
  const bundle =
    provider?.connectTools !== undefined && provider.connectDefault === offer.model.modelId;
  const accept = async () => {
    setBusy(true);
    try {
      const res = await api.putDefaultModel(projectId, {
        ...offer.model,
        ...(bundle ? { useConnectDefaults: true } : {}),
      });
      if (provider?.balance !== undefined) {
        setPinnedBalance({ projectId, provider: offer.model.provider });
      }
      onAccepted(res.defaultModel);
      toastSuccess(S.common.saved);
      onClose();
    } catch (e) {
      toastApiError(e);
      setBusy(false);
    }
  };
  return (
    <ConfirmModal
      open
      title={
        current !== undefined ? S.models.connectDefaultSwitchTitle : S.models.confirmDefaultTitle
      }
      tone="primary"
      confirmLabel={
        current !== undefined ? S.models.connectDefaultSwitch : S.models.connectDefaultSet
      }
      cancelLabel={
        current !== undefined ? S.models.connectDefaultKeep : S.models.connectDefaultNotNow
      }
      busy={busy}
      onClose={onClose}
      onConfirm={() => void accept()}
    >
      <p className="text-sm text-gray-700 dark:text-gray-300">
        {current !== undefined
          ? S.models.connectDefaultOffer(
              S.models.modelInGroup(displayName(current, rows), groupLabel(current.provider)),
              model,
            )
          : S.models.connectDefaultOfferUnset(group, model)}
      </p>
      {bundle && (
        <p className="mt-2 text-balance text-sm text-gray-700 dark:text-gray-300">
          {S.models.connectDefaultTools(group)}
        </p>
      )}
    </ConfirmModal>
  );
}
