/**
 * Agent settings page "Vault" tab: an Agent-level key-value vault
 * (agent_state/.vault.toml). Composed as a settings page: the enable switch as a settings row,
 * the template Alert, then a Section of variables (header action: the AI and manual add paths;
 * content: an ItemGroup of keys, each Item its name and masked value with a row DropdownMenu
 * holding Delete), then the prompt FieldSet. Add opens a dialog
 * (vault-add-dialog.tsx: key + value, value uses a password field). Saving goes through PUT with
 * whole-table replace semantics: keys absent from the body are deleted, and
 * resending only the key name means keep the original value (plaintext never comes
 * back to the frontend); only owners can edit, members are read-only.
 * The key name is injected into the Agent's system prompt to inform the model; the
 * value is injected only into the exec_command subprocess environment, never into
 * the model context.
 *
 * Prompt-injection controls (usePromptInjection): the vault.enabled switch, the
 * {{VAULT}}-placeholder alert (with legacy-template migration) and the editable
 * vault.prompt section, mirroring the Memory tab — owner-only, like the table edits.
 */
import { Fragment, useCallback, useEffect, useState } from "react";
import type { VaultEntryInfo, VaultUpdateRequest } from "@prismshadow/penguin-library-agent/types";
import {
  Alert,
  AlertDescription,
  Badge,
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
} from "@prismshadow/penguin-kit";
import { KeyRoundIcon, TriangleAlertIcon } from "lucide-react";
import type { Failure } from "@prismshadow/penguin-web/internal";
import { toastSuccess } from "@prismshadow/penguin-ui";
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
import { AiCreateModal, AiCreateButtons } from "@prismshadow/penguin-web/internal-hub";
import { ConfirmDialog, HelpFold, Loading } from "./kit-parts";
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
      toastSuccess(S.agent.savedTakesEffect);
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
      {/* What the vault is and when a value takes effect is read once and then in the way; the
          list below is what the tab is for. The tab bar carries the title, so the disclosure names
          itself instead of hanging a "?" off nothing. */}
      <HelpFold label={S.agent.tabVault}>
        {S.vault.desc}
        {!isOwner && <span className="mt-1.5 block">{S.vault.readOnlyHint}</span>}
      </HelpFold>

      {/* The switch, the list and the prompt arrive in one answer; until then the tab's one wait
          stands under the description, or the alert of a failed one. */}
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
          {toggleCard}
          {alertStrip}

          <Section>
            <SectionHeader>
              <SectionTitle render={<h2 />} className="gap-2">
                {S.vault.listTitle}
                {entries.length > 0 && (
                  <Badge variant="secondary" className="tabular-nums">
                    {entries.length}
                  </Badge>
                )}
              </SectionTitle>
              {/* Add (owner): the AI path and the form side by side; submitting a key that is
                  already configured overwrites it, after a question. */}
              {isOwner && (
                <SectionAction>
                  <AiCreateButtons
                    size="sm"
                    disabled={busy}
                    onAi={() => setAiAdding(true)}
                    onManual={() => setAdding(true)}
                  />
                </SectionAction>
              )}
            </SectionHeader>
            <SectionContent>
              {entries.length === 0 ? (
                <Empty className="rounded-xl border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <KeyRoundIcon aria-hidden />
                    </EmptyMedia>
                    <EmptyTitle>{S.vault.empty}</EmptyTitle>
                  </EmptyHeader>
                </Empty>
              ) : (
                <ItemGroup className="rounded-xl border bg-card" aria-label={S.vault.listTitle}>
                  {entries.map((entry, i) => (
                    <Fragment key={entry.key}>
                      {i > 0 && <ItemSeparator />}
                      <ThingMenu
                        getItems={() =>
                          isOwner && !busy
                            ? [deleteEntry(() => setDeleting(entry.key), S.vault.remove)]
                            : []
                        }
                        render={<Item size="sm" />}
                      >
                        <ItemMedia variant="icon" className="text-muted-foreground">
                          <KeyRoundIcon aria-hidden />
                        </ItemMedia>
                        <ItemContent className="min-w-0">
                          <ItemTitle className="font-mono break-all">{entry.key}</ItemTitle>
                          <ItemDescription className="font-mono text-xs">
                            <span className="sr-only">{S.vault.valueMasked}: </span>
                            {entry.valueMasked}
                          </ItemDescription>
                        </ItemContent>
                        {isOwner && (
                          <ItemActions>
                            <ThingMenuButton
                              label={S.vault.rowActions(entry.key)}
                              disabled={busy}
                            />
                          </ItemActions>
                        )}
                      </ThingMenu>
                    </Fragment>
                  ))}
                </ItemGroup>
              )}
            </SectionContent>
          </Section>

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
