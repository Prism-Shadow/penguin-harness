/** One provider on the models page. */
import { useState, type ReactNode } from "react";
import { toast } from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  S,
  useTheme,
  type ProviderGroup,
  userProviderInfo,
  toastApiError,
} from "@prismshadow/penguin-web/internal";
import { PENGUIN_GO_PROVIDER_ID, providerInfo } from "../../model-catalog/index";
import { isCustomLikeGroup } from "./protocol-types";
import { ProviderConnect } from "./provider-connect";
import { ProviderPane } from "./provider-pane";
import { KindTile } from "./kind-tile";
import { byKind } from "./model-kinds";
import { type ModelTablePart } from "./model-table";
import { type UsageTarget } from "./default-models";
import { ProviderSettingsDialog } from "./provider-settings-dialog";
import { GroupSettingsControl } from "./group-settings-menu";
import { modelGroupSortOf } from "./model-sort";
import { groupHeaderActions, groupKeyFromEnv, groupKeyStored } from "./group-header";
import { askBalance, GroupBalance } from "./group-balance";
import { DisconnectConfirm, GroupConfirm, GroupConnection } from "./group-connection";
import { isPinned, usePinnedBalance } from "./balance";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { type RowState } from "./model-rows";
import type { useConnect } from "./use-connect";
import type { ModelsTable } from "./use-models-table";
import type { usePresets } from "./use-presets";
import type { useProviderOrder } from "./use-provider-order";
import type { useSpeedTest } from "./use-speed-test";

/** What of the page a provider's view works on. */
interface ProviderPageParts {
  projectId: string | null;
  isOwner: boolean;
  table: ModelsTable;
  speed: ReturnType<typeof useSpeedTest>;
  order: ReturnType<typeof useProviderOrder>;
  connect: ReturnType<typeof useConnect>;
  presets: ReturnType<typeof usePresets>;
  detectedEnvKeys: ReadonlySet<string>;
  usageOf: (row: RowState | undefined) => UsageTarget[];
  addModelTo: (id: string) => void;
  tableOf: (parts: readonly ModelTablePart[]) => ReactNode;
}

/** A provider with what its header and menu offer (group-header.ts), and the dialogs those open. */
export function useProviderView({
  projectId,
  isOwner,
  table: { rows, providers, defaultModel, visionModel, adopt, persist, busy, setBusy },
  speed,
  order,
  connect,
  presets,
  detectedEnvKeys: envKeysDetected,
  usageOf,
  addModelTo,
  tableOf,
}: ProviderPageParts) {
  const { currency } = useTheme();
  /** The balance pinned beside the user name: its provider keeps the pin, to undo it. */
  const pinnedBalance = usePinnedBalance();
  /** Keys typed and not saved yet, per provider: another one can be looked at meanwhile. */
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  // The provider each question or dialog is open for.
  const [speedFor, setSpeedFor] = useState<string | null>(null);
  const [disconnectFor, setDisconnectFor] = useState<string | null>(null);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const [deleteGroupFor, setDeleteGroupFor] = useState<string | null>(null);

  const rowsOf = (id: string) => rows?.filter((r) => r.provider === id) ?? [];

  const syncPlatformModels = async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      const res = await api.syncPlatformModels(projectId);
      adopt(res);
      if (res.added === 0 && res.updated === 0) toast.info(S.models.platformUpToDate);
      else toast.success(S.models.platformSyncResult(res.added, res.updated));
      // Built-in ones that the platform's catalogue lacks and a sync can't add.
      if (res.unlisted !== undefined && res.unlisted.length > 0) {
        toast.info(S.models.platformUnlisted(res.unlisted.length));
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === "platform_reauthorization_required") {
        connect.signIn(PENGUIN_GO_PROVIDER_ID);
      } else {
        toastApiError(error);
      }
    } finally {
      setBusy(false);
    }
  };

  /**
   * Why the speed test leaves a model out; undefined when it tests it. A tool model is asked what the
   * job it does asks for: one in no use has no such request, and a video would take minutes and cost
   * the most of any.
   */
  const speedSkipReason = (row: RowState): string | undefined => {
    if (row.chatEligible !== false) return undefined;
    const jobs = usageOf(row);
    if (jobs.length === 0) return S.models.speedSkipUnused;
    if (jobs.every((job) => job.key === "t2v")) return S.models.speedSkipVideo;
    return undefined;
  };

  const pane = (group: ProviderGroup<RowState>, usable: boolean, answered: boolean) => {
    if (projectId === null) return null;
    const { provider } = group;
    const id = provider.id;
    const connection = providers[id];
    const keyStored = groupKeyStored(connection);
    const actions = groupHeaderActions(provider, {
      isOwner,
      keyStored,
      keyFromEnv: groupKeyFromEnv(group.rows),
      balancePinned: isPinned(pinnedBalance, projectId, id),
    });
    const addModel = actions.includes("addModel") ? () => addModelTo(id) : undefined;
    const lacksPresets =
      isOwner &&
      group.rows.length === 0 &&
      presets.delta?.items.some((ref) => ref.startsWith(`${id}/`)) === true;
    return (
      <ProviderPane
        key={id}
        provider={provider}
        rows={group.rows}
        group={connection}
        answered={answered}
        favourite={order.favourite(id)}
        onFavourite={() => order.toggleFavourite(id)}
        balance={
          actions.includes("balance") && (
            <GroupBalance projectId={projectId} provider={provider} connection={connection} />
          )
        }
        connection={
          // Without a key of its own, the card under the header or its Sign in button is the way; a
          // member reads the key's line.
          actions.includes("connect") &&
          keyStored &&
          isOwner && (
            <GroupConnection
              provider={provider}
              busy={busy}
              actions={{
                onConnect: () => connect.signIn(id),
                onSyncModels: () => void syncPlatformModels(),
                onDisconnect: () => setDisconnectFor(id),
              }}
            />
          )
        }
        onStopSpeedTest={
          speed.running === id
            ? { onClick: speed.stop, disabled: busy || speed.stopping }
            : undefined
        }
        menu={
          <GroupSettingsControl
            provider={provider}
            sort={modelGroupSortOf(order.sorts, id)}
            onSort={(sort) => order.sort(id, sort)}
            onSettings={isOwner ? () => setSettingsFor(id) : undefined}
            busy={busy}
            actions={{
              addModel: addModel && { onClick: addModel, disabled: busy },
              balance: actions.includes("balance")
                ? { onClick: () => void askBalance(projectId, provider, currency), disabled: false }
                : undefined,
              // It starts a run after the confirmation; one provider's at a time.
              speedTest:
                // A server of one's own may answer without a key, which only a run can tell.
                actions.includes("speedTest") &&
                (usable || (group.rows.length > 0 && isCustomLikeGroup(id)))
                  ? { onClick: () => setSpeedFor(id), disabled: busy || speed.running !== null }
                  : undefined,
              deleteGroup: actions.includes("deleteGroup")
                ? { onClick: () => setDeleteGroupFor(id), disabled: busy }
                : undefined,
            }}
          />
        }
        connect={
          !usable &&
          isOwner && (
            <ProviderConnect
              projectId={projectId}
              provider={provider}
              draft={keyDrafts[id] ?? ""}
              onDraft={(key) => setKeyDrafts((now) => ({ ...now, [id]: key }))}
              busy={busy}
              onSignIn={() => connect.signIn(id)}
              onSettings={() => setSettingsFor(id)}
              onConnected={(res) => {
                adopt(res);
                // A dialog that follows is the answer itself: a toast would lie over its buttons.
                if (lacksPresets) presets.askAdd();
                else if (res.defaultOffer !== undefined) connect.offerDefault(res.defaultOffer);
                else toast.success(S.models.connectedNow(provider.label));
              }}
            />
          )
        }
        onSignIn={
          actions.includes("connect") && !keyStored && isOwner
            ? { onClick: () => connect.signIn(id), disabled: busy }
            : undefined
        }
        onChangeKey={isOwner ? () => setSettingsFor(id) : undefined}
        table={tableOf(
          byKind(group.rows).map(({ kind, rows }, _, parts) => ({
            id: kind,
            name: S.models.kinds[kind],
            ...(parts.length > 1 && {
              title: (
                <span className="flex items-center gap-2">
                  <KindTile kind={kind} />
                  {S.models.kinds[kind]}
                </span>
              ),
            }),
            rows,
            group: connection,
            answered,
            usable,
          })),
        )}
        onAddModel={isOwner ? addModel : undefined}
        onAddPresets={lacksPresets ? presets.askAdd : undefined}
      />
    );
  };

  const dialogs = projectId !== null && (
    <>
      <DialogPresence when={disconnectFor}>
        {(disconnectFor, presence) => (
          <DisconnectConfirm
            host={{ projectId, adopt, setBusy }}
            provider={providerInfo(disconnectFor) ?? userProviderInfo(disconnectFor)}
            busy={busy}
            onClose={() => setDisconnectFor(null)}
            {...presence}
          />
        )}
      </DialogPresence>

      <DialogPresence when={rows && settingsFor !== null ? { rows, settingsFor } : null}>
        {({ rows, settingsFor }, presence) => (
          <ProviderSettingsDialog
            key={settingsFor}
            projectId={projectId}
            provider={providerInfo(settingsFor) ?? userProviderInfo(settingsFor)}
            group={providers[settingsFor]}
            rows={rows.filter((r) => r.provider === settingsFor)}
            detectedEnvKeys={envKeysDetected}
            onClose={() => setSettingsFor(null)}
            onSaved={(res) => {
              adopt(res);
              setSettingsFor(null);
              if (res.defaultOffer !== undefined) connect.offerDefault(res.defaultOffer);
            }}
            {...presence}
          />
        )}
      </DialogPresence>

      <DialogPresence when={rows && deleteGroupFor !== null ? { rows, deleteGroupFor } : null}>
        {({ rows, deleteGroupFor }, presence) => (
          <GroupConfirm
            {...presence}
            title={S.models.deleteGroupTitle}
            confirmLabel={S.common.delete}
            destructive
            onClose={() => setDeleteGroupFor(null)}
            onConfirm={() => {
              const target = deleteGroupFor;
              setDeleteGroupFor(null);
              const removed = rows.filter((r) => r.provider === target);
              if (removed.length === 0) return;
              // The server refuses a pointer at a model that is gone.
              void persist(
                rows.filter((r) => r.provider !== target),
                defaultModel?.provider === target ? undefined : defaultModel,
                visionModel?.provider === target ? undefined : visionModel,
                S.models.groupDeleted(removed.length),
              );
            }}
          >
            {S.models.deleteGroupConfirm(
              userProviderInfo(deleteGroupFor).label,
              rows.filter((r) => r.provider === deleteGroupFor).length,
            )}
          </GroupConfirm>
        )}
      </DialogPresence>

      <DialogPresence when={speedFor}>
        {(speedFor, presence) => (
          <GroupConfirm
            {...presence}
            title={S.models.speedTestTitle}
            confirmLabel={S.models.speedTestStart}
            onClose={() => setSpeedFor(null)}
            onConfirm={() => {
              const id = speedFor;
              setSpeedFor(null);
              void speed.run(id, rowsOf(id), speedSkipReason);
            }}
          >
            {S.models.speedTestConfirm(rowsOf(speedFor).length)}
          </GroupConfirm>
        )}
      </DialogPresence>
    </>
  );
  return { pane, dialogs };
}
