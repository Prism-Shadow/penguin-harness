/** A Project's model table, as its page reads and writes it. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type {
  ModelRefDto,
  ModelsResponse,
  ModelsUpdateRequest,
  ProviderConnectionUpdate,
} from "@prismshadow/penguin-server/api";
import { toast } from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  useAuth,
  sameModelRef,
  notifyModelsChanged,
  onModelsChanged,
  toastApiError,
  failureNode,
} from "@prismshadow/penguin-web/internal";
import { clearDraftModelRef } from "@prismshadow/penguin-web/internal-hub";
import { applyProviderUpdate, type ProviderConnections } from "./connection";
import { refMapKey, rowRef, rowToEntry, toRow, type RowState } from "./model-rows";

export function useModelsTable(
  projectId: string | null,
  /** Stable: what else goes with the table. */
  onReload: () => void,
) {
  const userId = useAuth().user?.userId ?? null;
  const [rows, setRows] = useState<RowState[] | null>(null);
  /** The answer the rows were made from, as the defaults read it. */
  const [stored, setStored] = useState<ModelsResponse | null>(null);
  /** Every group's stored connection. */
  const [providers, setProviders] = useState<ProviderConnections>({});
  const [defaultModel, setDefaultModel] = useState<ModelRefDto | undefined>(undefined);
  /** It describes images for the models that read none. */
  const [visionModel, setVisionModel] = useState<ModelRefDto | undefined>(undefined);
  /** Undefined until the totals are read, and where they can't be: no figure then, and no error. */
  const [usedTokens, setUsedTokens] = useState<Map<string, number>>();
  const [loadError, setLoadError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);

  /** This page is telling the others that the table changed, so it doesn't read it again itself. */
  const telling = useRef(false);
  /** Reads asked and writes landed so far: a read's answer applies only while nothing newer has come. */
  const asked = useRef(0);
  const show = useCallback(
    (res: ModelsResponse) => {
      setStored(res);
      setRows(res.models.map(toRow));
      setProviders(res.providers ?? {});
      setDefaultModel(res.defaultModel);
      setVisionModel(res.visionModel);
      if (!projectId) return;
      telling.current = true;
      notifyModelsChanged(projectId);
      telling.current = false;
    },
    [projectId],
  );
  /** Takes what a write answered: a read asked before it holds the table from before. */
  const adopt = useCallback(
    (res: ModelsResponse) => {
      asked.current++;
      show(res);
    },
    [show],
  );

  const load = useCallback(async () => {
    if (!projectId) return;
    const ask = ++asked.current;
    setLoadError(null);
    try {
      const res = await api.getModels(projectId, null);
      if (ask === asked.current) show(res);
    } catch (e) {
      if (ask === asked.current) {
        setLoadError(failureNode(e, { what: "a Project's models could not be listed" }));
      }
    }
    try {
      const totals = await api.getUsageModelTotals(projectId);
      setUsedTokens(
        new Map(totals.totals.map((t) => [refMapKey(t.provider, t.modelId), t.tokens])),
      );
    } catch {
      setUsedTokens(undefined);
    }
  }, [projectId, show]);

  /** Reads the table from nothing. */
  const reload = useCallback(() => {
    setRows(null);
    onReload();
    void load();
  }, [load, onReload]);

  // Changed elsewhere in this window: by the defaults' dialog over this page, or the key dialog.
  useEffect(
    () =>
      onModelsChanged((changed) => {
        if (changed === projectId && !telling.current) void load();
      }),
    [projectId, load],
  );

  // Back on the page, its table stands until the new one is here, and so does a dialog open on it.
  const readFor = useRef<string | null>(null);
  useEffect(() => {
    if (readFor.current === projectId) void load();
    else reload();
    readFor.current = projectId;
  }, [projectId, load, reload]);

  /**
   * Writes the whole table; true once it landed. A refused write leaves the table on screen as the
   * server last answered.
   */
  const persist = async (
    nextRows: RowState[],
    nextDefault: ModelRefDto | undefined,
    /** Undefined keeps the stored one while its row is there. */
    nextVision: ModelRefDto | undefined,
    /** Said once it landed; "saved" by default. */
    successText?: string,
    /** Group connections written in the same request (an import writes its group's once). */
    providerUpdates?: Record<string, ProviderConnectionUpdate>,
  ): Promise<boolean> => {
    if (!projectId) return false;
    setBusy(true);
    // It must point at a row that is still there and reads images.
    const effectiveVision =
      nextVision && nextRows.some((r) => sameModelRef(rowRef(r), nextVision) && r.vision)
        ? nextVision
        : undefined;
    // Each row's blank fields are judged against its group as this request will leave it.
    const groupAfter = (id: string) =>
      providerUpdates?.[id] !== undefined
        ? applyProviderUpdate(providers[id], providerUpdates[id]!)
        : providers[id];
    try {
      const body: ModelsUpdateRequest = {
        models: nextRows.map((r) => rowToEntry(r, groupAfter(r.provider))),
      };
      if (providerUpdates !== undefined) body.providers = providerUpdates;
      if (nextDefault) body.defaultModel = nextDefault;
      if (effectiveVision !== undefined) body.visionModel = effectiveVision;
      const res = await api.putModels(projectId, body);
      adopt(res);
      // A new default: the draft chat follows it rather than the model picked before.
      if (userId && res.defaultModel && !sameModelRef(res.defaultModel, defaultModel)) {
        clearDraftModelRef(userId, projectId);
      }
      toast.success(successText ?? S.common.saved);
      return true;
    } catch (e) {
      toastApiError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return {
    rows,
    stored,
    providers,
    defaultModel,
    setDefaultModel,
    visionModel,
    usedTokens,
    loadError,
    busy,
    setBusy,
    adopt,
    reload,
    persist,
  };
}

export type ModelsTable = ReturnType<typeof useModelsTable>;
