/**
 * An Agent's keys (agent_state/.vault.toml): the keys as rows with their masked values, then the
 * switch that lets the model know their names, and folded at the end what it is told.
 *
 * A write replaces the whole table: a key left out of it is deleted, and a key sent without a value
 * keeps the one it has, since no value ever comes back from the server. Only an owner writes. The
 * model is told the names; the values reach the shell commands it runs and nothing else.
 */
import { useCallback, useEffect, useState } from "react";
import type { VaultEntryInfo, VaultUpdateRequest } from "@prismshadow/penguin-library-agent/types";
import {
  Alert,
  AlertDescription,
  CreateMenu,
  InsetGroup,
  InsetGroupFootnote,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  toast,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import type { Failure } from "@prismshadow/penguin-web/internal";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  ThingMenu,
  ThingMenuButton,
  deleteEntry,
  failureOf,
  ReadFailed,
  toastFailure,
  useProject,
  useAgentLocation,
  useAgentsOn,
} from "@prismshadow/penguin-web/internal";
import { AiCreateModal } from "@prismshadow/penguin-web/internal-hub";
import { SettingsRow, sentences } from "@prismshadow/penguin-library-setting/web/settings-kit";
import { ConfirmDialog, Loading } from "./kit-parts";
import { PartGroup } from "./part-row";
import { usePromptInjection } from "./prompt-injection-controls";

import { VaultAddDialog } from "./vault-add-dialog";
import { useAgentListReload } from "./use-agent-list-reload";

export function VaultTab({
  agentId,
  onConfigChanged,
}: {
  agentId: string;
  /** Config writes (toggle / prompt / placeholder insert) happen here directly, so the settings page must refetch its own copy — otherwise a later Prompt-tab save from stale data would silently revert them. */
  onConfigChanged?: () => void;
}) {
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const isOwner = currentProject?.role === "owner";
  /** The machine the Agent lives on (null: this server), and the Agents that server runs. */
  const machineId = useAgentLocation();
  const agents = useAgentsOn(machineId);
  const reloadAgents = useAgentListReload(machineId);
  // Prompt-injection controls follow the tab's existing gate: owner-only edits.
  const { applyConfig, toggleCard, alertStrip, promptSection } = usePromptInjection({
    agentId,
    feature: "vault",
    strings: S.vault.injection,
    canEdit: isOwner,
    onConfigChanged,
  });

  const [entries, setEntries] = useState<VaultEntryInfo[] | null>(null);
  // Tab-level error is only the initial load failure; saves/deletes report via toast.
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null);
  const [busy, setBusy] = useState(false);
  // Add dialog: its form, its errors and its overwrite question travel with it (vault-add-dialog.tsx).
  const [adding, setAdding] = useState(false);
  /** "Add with AI" dialog: its prompt goes to the Project's default agent, naming this agent as the target. */
  const [aiAdding, setAiAdding] = useState(false);
  // Key pending deletion confirmation (non-null shows the confirm modal).
  const [deleting, setDeleting] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!projectId || !agentId) return;
    setEntries(null);
    try {
      // The injection controls' state loads in parallel with the tab's own table.
      const [res, configView] = await Promise.all([
        api.getVault(projectId, agentId, machineId),
        api.getAgentConfig(projectId, agentId, machineId),
      ]);
      setEntries(res.entries);
      applyConfig(configView.config);
      setFailed(null);
    } catch (e) {
      setFailed({ cause: e });
    }
  }, [projectId, agentId, machineId, applyConfig]);

  useEffect(() => {
    setFailed(null);
    void load();
  }, [load]);

  /** Persist a change immediately (add / delete): returns null on success, an error message on failure — the caller decides whether it lands inside the modal or at the tab level. */
  const persist = async (body: VaultUpdateRequest): Promise<Failure | null> => {
    if (!projectId || !agentId) return { text: S.common.unknownError, report: null };
    setBusy(true);
    try {
      const res = await api.putVault(projectId, agentId, body, machineId);
      setEntries(res.entries);
      toast.success(S.agent.savedTakesEffect);
      // Add / delete moves the agent card's vault-key count; refresh the list provider too.
      void reloadAgents();
      return null;
    } catch (e) {
      return failureOf(e);
    } finally {
      setBusy(false);
    }
  };

  /** Keep existing keys (resending only the key name = keep the original value), excluding excludeKey. */
  const keepEntries = (excludeKey?: string) =>
    (entries ?? [])
      .filter((e) => e.key !== excludeKey)
      .map((e): VaultUpdateRequest["entries"][number] => ({ key: e.key }));

  /**
   * The add dialog's write. Upsert by key name: the existing entry is not resent beside the new
   * one, which PUT's duplicate-key validation would refuse.
   */
  const addEntry = (key: string, value: string) =>
    persist({ entries: [...keepEntries(key), { key, value }] });

  /** Confirm modal's "Confirm": closes the modal after deletion; a failure pops a toast. */
  const confirmRemove = async () => {
    if (deleting === null) return;
    const failure = await persist({ entries: keepEntries(deleting) });
    if (failure !== null) toastFailure(failure);
    setDeleting(null);
  };

  if (!projectId) return null;

  return (
    <div className="flex flex-col gap-6">
      {/* The switch, the keys and the prompt arrive in one answer. */}
      {entries === null ? (
        failed === null ? (
          <Loading rows={4} />
        ) : (
          <ReadFailed
            title={S.readFailed.vault}
            cause={failed.cause}
            context={{ what: "an Agent's vault could not be loaded" }}
            onRetry={load}
          />
        )
      ) : (
        <>
          <InsetGroup>
            <PartGroup
              label={S.agent.tabVault}
              foot={
                isOwner && (
                  <CreateMenu
                    variant="outline"
                    align="start"
                    label={S.vault.add}
                    disabled={busy}
                    ways={[
                      {
                        key: "own",
                        title: S.vault.create.own,
                        hint: S.vault.create.ownHint,
                        onSelect: () => setAdding(true),
                      },
                      {
                        key: "ai",
                        title: S.vault.create.ai,
                        hint: S.vault.create.aiHint,
                        onSelect: () => setAiAdding(true),
                      },
                    ]}
                  />
                )
              }
            >
              {entries.length === 0 && <SettingsRow label={S.vault.empty} />}
              {entries.map((entry) => (
                <ThingMenu
                  key={entry.key}
                  getItems={() =>
                    isOwner && !busy
                      ? [deleteEntry(() => setDeleting(entry.key), S.vault.remove)]
                      : []
                  }
                  render={<Item size="sm" />}
                >
                  <ItemContent className="min-w-0">
                    <ItemTitle className="font-mono font-normal break-all">{entry.key}</ItemTitle>
                    <ItemDescription className="font-mono">
                      <span className="sr-only">{S.vault.valueMasked}: </span>
                      {entry.valueMasked}
                    </ItemDescription>
                  </ItemContent>
                  {isOwner && (
                    <ItemActions>
                      <ThingMenuButton label={S.vault.rowActions(entry.key)} disabled={busy} />
                    </ItemActions>
                  )}
                </ThingMenu>
              ))}
            </PartGroup>
            <InsetGroupFootnote>
              {sentences(S.vault.desc, !isOwner && S.vault.readOnlyHint)}
            </InsetGroupFootnote>
          </InsetGroup>

          {toggleCard}
          {alertStrip}
          {promptSection}
        </>
      )}

      <VaultAddDialog
        open={adding}
        existingKeys={(entries ?? []).map((e) => e.key)}
        onAdd={addEntry}
        onClose={() => setAdding(false)}
      />

      {/* The AI path. Its lead is an honest warning: a value typed into the prompt is recorded in
          the conversation's Trace, whereas a value typed into the form never leaves the vault. The
          dialog's one exit already agrees with that warning — the prompt lands in a composer and is
          read once more before anything carries it to a provider. */}
      <AiCreateModal
        open={aiAdding}
        onClose={() => setAiAdding(false)}
        title={S.vault.aiAddTitle}
        intro={
          <Alert variant="warning">
            <TriangleAlertIcon aria-hidden />
            <AlertDescription className="text-foreground">{S.vault.aiAddIntro}</AlertDescription>
          </Alert>
        }
        placeholder={S.vault.aiAddPlaceholder}
        examples={S.vault.aiAddExamples}
        tail={S.vault.aiAddTail(agentId, projectId)}
        agents={agents}
        machineId={machineId}
      />

      {/* Delete confirmation, the same pattern as Agent / Session deletion. */}
      <ConfirmDialog
        open={deleting !== null}
        title={S.vault.deleteTitle}
        busy={busy}
        onClose={() => setDeleting(null)}
        onConfirm={() => void confirmRemove()}
        confirmLabel={S.common.delete}
      >
        {deleting !== null ? S.vault.deleteConfirm(deleting) : ""}
      </ConfirmDialog>
    </div>
  );
}
