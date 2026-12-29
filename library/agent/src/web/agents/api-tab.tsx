/**
 * An Agent's public API (the AMSP stream under /api/amsp/v1): the switch, how a program reaches the
 * Agent (address, keys), how its conversations run, how to call it, and Try it. Any member reads
 * it; only the Project owner changes it.
 *
 * All of it is this server's, kept in its database and not in the Agent State, so that the Agent
 * can neither expose itself nor loosen its own approvals. The admin's server-wide switch overrides
 * every Agent, and the tab's own read carries it, so every member sees why the switch is off.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type {
  AgentApiKeyInfo,
  AgentApiResponse,
  AgentApiSettings,
  AgentApiUpdateRequest,
  ApprovalMode,
} from "@prismshadow/penguin-server/api";
import { Alert, AlertDescription, CopyButton, useUnsavedChanges } from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  useLocale,
  useAgentLocation,
  useMachineInfo,
  toastApiError,
  failureNode,
  ReadFailed,
} from "@prismshadow/penguin-web/internal";
import { APPROVAL_MODES } from "@prismshadow/penguin-web/internal-hub";
import {
  SettingsCard,
  SettingsRow,
  ChoiceSelect,
  SettingsSwitchRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { ApiSessionSettings, ApiConcurrencySettings } from "./api-session-settings";
import { AgentApiOffConfirm, DeleteKeyConfirm, KeylessOnConfirm } from "./api-confirms";
import { ApiExamples, agentApiBaseUrl, agentApiRef } from "./api-examples";
import { ApiKeys } from "./api-keys";
import { ApiTryPanel } from "./api-try-panel";
import { Loading, Tip } from "./kit-parts";
import { useAgentListReload } from "./use-agent-list-reload";
export interface ApiTabViewProps {
  projectId: string;
  agentId: string;
  settings: AgentApiSettings;
  /** The admin's server-wide switch, as the tab's own read reports it to every member. */
  serverEnabled: boolean;
  isOwner: boolean;
  locale: "zh" | "en";
  busy: boolean;
  baseUrl: string;
  /** What the Base URL is called: by default plain; for a machine's Agent, where the URL is. */
  baseUrlLabel?: string;
  agentRef: string;
  /** The name typed for a new key; null while no key is being made. */
  draftName: string | null;
  draftError?: ReactNode;
  /** A just-created key's secret, until Done; null otherwise. */
  secret: string | null;
  sessionSettings: ReactNode;
  concurrencySettings: ReactNode;
  onToggleEnabled: (next: boolean) => void;
  onApprovalMode: (mode: ApprovalMode) => void;
  onToggleOpen: (next: boolean) => void;
  onStartKey: () => void;
  onDraftName: (name: string) => void;
  onCreateKey: () => void;
  onCancelKey: () => void;
  onSecretDone: () => void;
  onDeleteKey: (record: AgentApiKeyInfo) => void;
}

/** One value a program needs, with its copy button. */
function ConnectionRow({ label, value }: { label: string; value: string }) {
  return (
    <SettingsRow label={label} description={<span className="font-mono break-all">{value}</span>}>
      <Tip label={S.agent.apiCopy(label)}>
        <CopyButton value={value} size="icon-sm" aria-label={S.agent.apiCopy(label)} />
      </Tip>
    </SettingsRow>
  );
}

/** The tab as it reads for one state of the settings: it has no state of its own. */
export function ApiTabView(p: ApiTabViewProps) {
  const serverOff = !p.serverEnabled;
  const approvalId = `api-approval-mode-${p.agentRef}`;
  return (
    <div className="flex flex-col gap-6">
      {serverOff && (
        <Alert variant="warning">
          <TriangleAlertIcon aria-hidden />
          <AlertDescription>{S.agent.apiAdminOff}</AlertDescription>
        </Alert>
      )}
      <SettingsCard {...(p.isOwner ? {} : { footnote: S.agent.apiOwnerOnly })}>
        <SettingsSwitchRow
          label={S.agent.apiEnable}
          description={S.agent.apiEnableHint}
          checked={p.settings.enabled}
          onChange={p.onToggleEnabled}
          disabled={!p.isOwner || serverOff || p.busy}
        />
      </SettingsCard>

      {p.settings.enabled && (
        <>
          <SettingsCard title={S.agent.apiConnection}>
            <ConnectionRow label={p.baseUrlLabel ?? S.agent.apiBaseUrl} value={p.baseUrl} />
            <ConnectionRow label={S.agent.apiAgentId} value={p.agentRef} />
          </SettingsCard>

          <ApiKeys {...p} />

          {p.sessionSettings}

          <SettingsCard title={S.agent.apiRunLimits}>
            <SettingsRow
              label={S.agent.apiApprovalMode}
              labelFor={approvalId}
              description={S.agent.apiApprovalModeHint}
            >
              <ChoiceSelect<ApprovalMode>
                id={approvalId}
                aria-label={S.agent.apiApprovalMode}
                className="@max-lg:w-full"
                value={p.settings.approvalMode}
                disabled={!p.isOwner || p.busy}
                options={APPROVAL_MODES.map((mode) => ({
                  value: mode,
                  label: S.chat.approvalModeNames[mode] ?? mode,
                }))}
                onChange={p.onApprovalMode}
              />
            </SettingsRow>
            {p.concurrencySettings}
          </SettingsCard>

          <ApiExamples baseUrl={p.baseUrl} agentRef={p.agentRef} />

          {p.isOwner && (
            <ApiTryPanel
              // Another Agent's tab starts its own Try it: no Session carried over.
              key={p.agentRef}
              projectId={p.projectId}
              agentId={p.agentId}
              disabledReason={serverOff ? S.agent.apiAdminOff : undefined}
            />
          )}
        </>
      )}
    </div>
  );
}

export function ApiTab({
  projectId,
  agentId,
  isOwner,
}: {
  projectId: string;
  agentId: string;
  isOwner: boolean;
}) {
  const { locale } = useLocale();
  /** Where the Agent lives (null: this server). Its API is served over there, on that port. */
  const machineId = useAgentLocation();
  const machine = useMachineInfo(machineId);
  const reloadAgents = useAgentListReload(machineId);
  const [settings, setSettings] = useState<AgentApiSettings | null>(null);
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null);
  const [serverEnabled, setServerEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [confirmKeyless, setConfirmKeyless] = useState(false);
  const [deleting, setDeleting] = useState<AgentApiKeyInfo | null>(null);
  const [draftName, setDraftName] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<ReactNode>(undefined);
  const [secret, setSecret] = useState<string | null>(null);
  const take = (res: AgentApiResponse) => {
    setSettings(res.api);
    setServerEnabled(res.serverEnabled);
  };
  const dropDraft = () => {
    setDraftName(null);
    setDraftError(undefined);
  };
  // Leaving the tab with a typed name asks first; the row's own Cancel and Esc do not.
  useUnsavedChanges((draftName ?? "").trim() !== "", { discard: dropDraft });

  /** The newest read: an answer to an older one is not taken. */
  const asked = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const res = await api.getAgentApi(projectId, agentId, machineId);
      if (asked.current !== mine) return;
      take(res);
      setFailed(null);
    } catch (e) {
      if (asked.current === mine) setFailed({ cause: e });
    }
  }, [projectId, agentId, machineId]);
  useEffect(() => {
    setSettings(null);
    setFailed(null);
    void load();
    return () => {
      asked.current += 1;
    };
  }, [load]);

  /** One settings write: the stored answer replaces the view, a failure says why. */
  const write = async (patch: AgentApiUpdateRequest) => {
    setBusy(true);
    try {
      take(await api.putAgentApi(projectId, agentId, patch, machineId));
      // The Agents list marks an Agent whose API is on.
      if (patch.enabled !== undefined) void reloadAgents();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  const createKey = async () => {
    const name = (draftName ?? "").trim();
    if (name === "" || busy) return;
    setBusy(true);
    try {
      const res = await api.createAgentApiKey(projectId, agentId, { name }, machineId);
      setSettings((prev) => (prev === null ? prev : { ...prev, keys: [...prev.keys, res.key] }));
      setSecret(res.secret);
      setDraftName(null);
      setDraftError(undefined);
    } catch (e) {
      setDraftError(failureNode(e, { what: "an Agent API key could not be created" }));
    } finally {
      setBusy(false);
    }
  };

  if (failed !== null)
    return (
      <ReadFailed
        title={S.readFailed.agentApi}
        cause={failed.cause}
        context={{ what: "an Agent's API settings could not be loaded" }}
        onRetry={load}
      />
    );
  if (settings === null) return <Loading rows={3} />;

  return (
    <>
      <ApiTabView
        projectId={projectId}
        agentId={agentId}
        settings={settings}
        serverEnabled={serverEnabled}
        isOwner={isOwner}
        locale={locale}
        busy={busy}
        baseUrl={agentApiBaseUrl(
          machineId === null
            ? window.location.origin
            : `http://localhost:${machine?.port ?? "<port>"}`,
        )}
        {...(machine !== null ? { baseUrlLabel: S.agent.apiBaseUrlOnMachine(machine.label) } : {})}
        agentRef={agentApiRef(projectId, agentId)}
        draftName={draftName}
        {...(draftError !== undefined ? { draftError } : {})}
        secret={secret}
        sessionSettings={
          <ApiSessionSettings
            key={`settings:${projectId}/${agentId}`}
            projectId={projectId}
            agentId={agentId}
            settings={settings}
            disabled={!isOwner || busy}
            onSaved={take}
            onBusy={setBusy}
          />
        }
        concurrencySettings={
          <ApiConcurrencySettings
            key={`concurrency:${projectId}/${agentId}`}
            projectId={projectId}
            agentId={agentId}
            settings={settings}
            disabled={!isOwner || busy}
            onSaved={take}
            onBusy={setBusy}
          />
        }
        onToggleEnabled={(next) => {
          if (next) void write({ enabled: true });
          else setConfirmOff(true);
        }}
        onApprovalMode={(approvalMode) => void write({ approvalMode })}
        onToggleOpen={(open) => {
          if (open) setConfirmKeyless(true);
          else void write({ open: false });
        }}
        onStartKey={() => {
          setDraftName("");
          setDraftError(undefined);
        }}
        onDraftName={(name) => {
          setDraftName(name);
          setDraftError(undefined);
        }}
        onCreateKey={() => void createKey()}
        onCancelKey={dropDraft}
        onSecretDone={() => setSecret(null)}
        onDeleteKey={setDeleting}
      />
      <AgentApiOffConfirm
        open={confirmOff}
        projectId={projectId}
        agentId={agentId}
        machineId={machineId}
        onClose={() => setConfirmOff(false)}
        onWriting={() => setBusy(true)}
        onSettled={(outcome) => {
          if ("api" in outcome) {
            take(outcome);
            void reloadAgents();
          } else toastApiError(outcome.error);
          setBusy(false);
        }}
      />
      <KeylessOnConfirm
        open={confirmKeyless}
        projectId={projectId}
        agentId={agentId}
        machineId={machineId}
        onClose={() => setConfirmKeyless(false)}
        onWriting={() => setBusy(true)}
        onSettled={(outcome) => {
          if ("api" in outcome) take(outcome);
          else toastApiError(outcome.error);
          setBusy(false);
        }}
      />
      <DeleteKeyConfirm
        record={deleting}
        projectId={projectId}
        agentId={agentId}
        machineId={machineId}
        onClose={() => setDeleting(null)}
        onDeleted={(keyId) =>
          setSettings((prev) =>
            prev === null ? prev : { ...prev, keys: prev.keys.filter((k) => k.keyId !== keyId) },
          )
        }
      />
    </>
  );
}
