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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { S, toastApiError } from "@prismshadow/penguin-web/internal";
import { setPinnedBalance } from "./balance";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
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
  open = true,
  onOpenChangeComplete,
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
} & DialogPresenceProps) {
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
    <AlertDialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {current !== undefined
              ? S.models.connectDefaultSwitchTitle
              : S.models.confirmDefaultTitle}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {current !== undefined
              ? S.models.connectDefaultOffer(
                  S.models.modelInGroup(displayName(current, rows), groupLabel(current.provider)),
                  model,
                )
              : S.models.connectDefaultOfferUnset(group, model)}
            {bundle && (
              <span className="mt-2 block text-balance">{S.models.connectDefaultTools(group)}</span>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>
            {current !== undefined ? S.models.connectDefaultKeep : S.models.connectDefaultNotNow}
          </AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={() => void accept()}>
            {busy && <Spinner />}
            {current !== undefined ? S.models.connectDefaultSwitch : S.models.connectDefaultSet}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
