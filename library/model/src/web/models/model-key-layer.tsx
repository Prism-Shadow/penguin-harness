/**
 * Where a model's key is changed, over whatever page asked (lib/model-settings-request.ts): a
 * conversation whose request the provider refused over its key opens the provider's settings right
 * there, and the person goes on in the same conversation.
 *
 * - The key a model uses is its group's: the group's settings dialog opens in place.
 * - The model has a key of its own, or its own settings were asked for: those live in the model's
 *   dialog, on the Models page, which opens on it.
 * - A member of the Project can change neither, and is told who can.
 * - The dialog belongs to the conversation that asked: it goes with it, and is there at its return.
 */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import type { ModelsResponse } from "@prismshadow/penguin-server/api";
import { PageOverlaysProvider } from "@prismshadow/penguin-kit";
import { toastError } from "@prismshadow/penguin-ui";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import {
  S,
  getModels,
  notifyModelsChanged,
  onModelSettingsRequest,
  providerInfo,
  requestDefaultModels,
  toastApiError,
  useAskingPage,
  useProject,
  userProviderInfo,
} from "@prismshadow/penguin-web/internal";
import { modelEditPath } from "../connect-link";
import { detectedEnvKeys, toRow } from "./models-page";
import { ProviderSettingsDialog } from "./provider-settings-dialog";

export function ModelKeyLayer() {
  const navigate = useNavigate();
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const owner = currentProject?.role === "owner";
  const [open, setOpen] = useState<{ provider: string; table: ModelsResponse } | null>(null);
  const [page, ask] = useAskingPage(() => setOpen(null));

  useEffect(() => {
    setOpen(null);
    if (projectId === null) return;
    return onModelSettingsRequest(({ provider, modelId, what }) => {
      if (!owner) return toastError(S.errors.modelsOwnerOnly);
      const toPage = () => void navigate(modelEditPath(provider, modelId));
      if (what === "model") return toPage();
      ask();
      getModels(projectId, null).then((table) => {
        const row = table.models.find((m) => m.provider === provider && m.modelId === modelId);
        if (row?.credential?.apiKeyMasked !== undefined) toPage();
        else setOpen({ provider, table });
      }, toastApiError);
    });
  }, [projectId, owner, navigate, ask]);

  if (projectId === null) return null;
  return (
    <PageOverlaysProvider value={page}>
      <DialogPresence when={open}>
        {({ provider, table }, presence) => {
          const rows = table.models.map(toRow);
          return (
            <ProviderSettingsDialog
              projectId={projectId}
              provider={providerInfo(provider) ?? userProviderInfo(provider)}
              group={table.providers[provider]}
              rows={rows.filter((row) => row.provider === provider)}
              detectedEnvKeys={detectedEnvKeys(rows)}
              onClose={() => setOpen(null)}
              onSaved={(res) => {
                setOpen(null);
                notifyModelsChanged(projectId);
                // The first key of a Project without a default model: that question comes next.
                if (res.defaultOffer !== undefined && res.defaultOffer.current === undefined)
                  requestDefaultModels();
              }}
              {...presence}
            />
          );
        }}
      </DialogPresence>
    </PageOverlaysProvider>
  );
}
