/**
 * Two parts of the API page: the card of what a new API Session starts with (each choice is written
 * at once), and the row of the concurrency limit with its Save and Reset, for a card's end.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import type {
  AgentApiResponse,
  AgentApiSettings,
  AgentApiUpdateRequest,
  ModelsResponse,
} from "@prismshadow/penguin-server/api";
import { Button, Input } from "@prismshadow/penguin-kit";
import { useFormDraft, useSaving } from "@prismshadow/penguin-ui";
import {
  SettingsCard,
  SettingsFormFooter,
  SettingsRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  useInstantSetting,
  useAgentLocation,
  S,
  failureNode,
  ModelCatalogSelect,
  effectiveThinkingLevel,
  offersThinkingChoice,
  pickerLevels,
  sameModelRef,
  ThinkingLevelSelect,
} from "@prismshadow/penguin-web/internal";
import { WorkspaceSelect } from "@prismshadow/penguin-web/internal-hub";
interface ApiSettingsProps {
  projectId: string;
  agentId: string;
  settings: AgentApiSettings;
  disabled: boolean;
  onSaved: (response: AgentApiResponse) => void;
  onBusy: (busy: boolean) => void;
}

export function ApiConcurrencySettings({
  projectId,
  agentId,
  settings,
  disabled,
  onSaved,
  onBusy,
}: ApiSettingsProps) {
  const form = useFormDraft({ limit: String(settings.maxConcurrentRuns) });
  /** The machine the Agent lives on, where its API settings are; null for this server. */
  const machineId = useAgentLocation();
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<ReactNode>(null);
  const id = useId();
  useSaving(busy, form.scope);
  const limit = Number(form.draft.limit);
  const valid = form.draft.limit.trim() !== "" && Number.isSafeInteger(limit) && limit >= 1;
  // Checked on Save (the kit's Forms pattern); after the first press, as the box changes.
  const [submitted, setSubmitted] = useState(false);
  const error = submitted && !valid ? S.agent.apiConcurrencyInvalid : saveError;
  const save = async () => {
    if (!form.dirty || disabled || busy) return;
    setSubmitted(true);
    if (!valid) {
      document.getElementById(id)?.focus();
      return;
    }
    setBusy(true);
    onBusy(true);
    setSaveError(null);
    try {
      const response = await api.putAgentApi(
        projectId,
        agentId,
        { maxConcurrentRuns: limit },
        machineId,
      );
      onSaved(response);
      form.adopt({ limit: String(response.api.maxConcurrentRuns) });
    } catch (e) {
      setSaveError(failureNode(e, { what: "an Agent's API concurrency could not be saved" }));
    } finally {
      setBusy(false);
      onBusy(false);
    }
  };
  return (
    <>
      <SettingsRow
        label={S.agent.apiConcurrency}
        labelFor={id}
        description={S.agent.apiConcurrencyHint}
        error={error || undefined}
      >
        {(describedBy) => (
          <div data-field className="w-32 max-w-full @max-lg:w-full">
            <Input
              id={id}
              inputMode="numeric"
              value={form.draft.limit}
              disabled={disabled || busy}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy}
              onChange={(e) => {
                form.patch({ limit: e.target.value });
                setSaveError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) void save();
              }}
            />
          </div>
        )}
      </SettingsRow>
      <SettingsFormFooter
        dirty={form.dirty}
        busy={busy}
        onReset={() => {
          form.reset();
          setSaveError(null);
          setSubmitted(false);
        }}
        onSave={() => void save()}
        saveLabel={S.common.save}
        resetLabel={S.common.reset}
      />
    </>
  );
}

export function ApiSessionSettings({
  projectId,
  agentId,
  settings,
  disabled,
  onSaved,
  onBusy,
}: ApiSettingsProps) {
  /** The Agent's level and the Project's new-chat level, what a run without an API level starts from. */
  const [inherited, setInherited] = useState<{ agent: string; project?: string } | null>(null);
  const [models, setModels] = useState<ModelsResponse | null>(null);
  /** The machine the Agent lives on (null: this server): its models, defaults and Workspaces. */
  const machineId = useAgentLocation();
  const [loadError, setLoadError] = useState<ReactNode>(null);
  useEffect(() => {
    let cancelled = false;
    setModels(null);
    setInherited(null);
    setLoadError(null);
    void Promise.all([
      api.getModels(projectId, machineId),
      api.getAgentConfig(projectId, agentId, machineId),
      api.getChatDefaults(projectId, machineId),
    ]).then(
      (res) => {
        if (!cancelled) {
          setModels(res[0]);
          setInherited({
            agent: res[1].config.model?.thinkingLevel ?? "",
            ...(res[2].thinkingLevel !== undefined ? { project: res[2].thinkingLevel } : {}),
          });
        }
      },
      (error: unknown) => {
        if (cancelled) return;
        setLoadError(
          failureNode(error, { what: "an Agent's API conversation settings could not be loaded" }),
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [projectId, agentId, machineId]);

  const write = useInstantSetting<AgentApiUpdateRequest>({}, async (patch) => {
    onBusy(true);
    try {
      onSaved(await api.putAgentApi(projectId, agentId, patch, machineId));
    } finally {
      onBusy(false);
    }
  });
  const value = { ...settings, ...write.value };
  const locked = disabled || write.busy;
  /** The model the level applies to: the one set here, else the Project default. */
  const thinkingRef = value.model ?? models?.defaultModel;
  const thinkingRow = thinkingRef
    ? models?.models.find((m) => sameModelRef(m, thinkingRef))
    : undefined;
  const defaultThinking =
    inherited === null
      ? null
      : effectiveThinkingLevel(inherited.agent, inherited.project, thinkingRow);
  return (
    <SettingsCard title={S.agent.apiSessionSettings} footnote={S.agent.apiSessionSettingsHint}>
      <SettingsRow label={S.chat.model} error={loadError ?? undefined}>
        {value.model !== null && (
          <Button
            size="sm"
            variant="ghost"
            disabled={locked}
            onClick={() => void write.set({ model: null })}
          >
            {S.company.modelClear}
          </Button>
        )}
        <ModelCatalogSelect
          models={models?.models ?? []}
          value={value.model}
          {...(models?.defaultModel !== undefined ? { defaultModel: models.defaultModel } : {})}
          onChange={(model) => void write.set({ model })}
          disabled={locked || models === null}
          variant="form"
          emptyLabel={S.company.modelProjectDefault}
        />
      </SettingsRow>
      {/* The level applies to the model above (the Project default when none is set): that
          model's levels, and no row at all for a model with nothing to choose. There is no
          "unset": the server stores a level on every write (the one shown until then is the
          level a run starts from), and converts it when the model changes. */}
      {offersThinkingChoice(pickerLevels(thinkingRow)) && (
        <SettingsRow label={S.chat.thinkingLevel}>
          <ThinkingLevelSelect
            variant="form"
            value={value.thinkingLevel ?? defaultThinking}
            disabled={locked}
            row={thinkingRow}
            {...(settings.thinkingLevel !== null ? { storedLevel: settings.thinkingLevel } : {})}
            onChange={(level) =>
              void write.set({
                thinkingLevel: level as NonNullable<AgentApiSettings["thinkingLevel"]>,
              })
            }
          />
        </SettingsRow>
      )}
      <SettingsRow label={S.chat.workspace}>
        <WorkspaceSelect
          projectId={projectId}
          agentId={agentId}
          workspace={value.workspace ?? ""}
          onChange={(workspace) => void write.set({ workspace: workspace || null })}
          // A machine's Agent runs its API sessions there: the Workspace is browsed on it alone.
          {...(machineId !== null ? { machineId, chooseMachine: false } : {})}
          variant="form"
          disabled={locked}
        />
      </SettingsRow>
    </SettingsCard>
  );
}
