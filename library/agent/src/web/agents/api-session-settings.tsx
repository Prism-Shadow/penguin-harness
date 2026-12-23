/**
 * The API tab's settings sections, on the settings page's FieldSet idiom: the defaults a new API
 * Session starts with (each picker writes at once), and the concurrency limit, a typed field that
 * Save writes and Reset drops.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import type {
  AgentApiResponse,
  AgentApiSettings,
  AgentApiUpdateRequest,
  ModelsResponse,
} from "@prismshadow/penguin-server/api";
import {
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
  Input,
  Spinner,
} from "@prismshadow/penguin-kit";
import { useFormDraft, useSaving } from "@prismshadow/penguin-ui";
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
    <form
      noValidate
      className="min-w-0"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor={id} info={S.agent.apiConcurrencyHint}>
          {S.agent.apiConcurrency}
        </FieldLabel>
        {/* The field's own Save: it writes this number alone (the pickers above write at once,
            so a form foot would claim them too). It stays on the field's row, the field's height,
            and only while there is an edit to write or drop. */}
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={id}
            type="number"
            min={1}
            step={1}
            className="min-w-0 flex-1 tabular-nums sm:max-w-sm"
            value={form.draft.limit}
            disabled={disabled || busy}
            aria-invalid={error ? true : undefined}
            {...(error ? { "aria-describedby": `${id}-error` } : {})}
            onChange={(e) => {
              form.patch({ limit: e.target.value });
              setSaveError(null);
            }}
          />
          {(form.dirty || busy) && (
            <>
              <Button
                variant="outline"
                disabled={disabled || busy}
                onClick={() => {
                  form.reset();
                  setSaveError(null);
                  setSubmitted(false);
                }}
              >
                {S.common.reset}
              </Button>
              <Button type="submit" disabled={disabled || busy}>
                {busy && <Spinner data-icon="inline-start" />}
                {S.common.save}
              </Button>
            </>
          )}
        </div>
        <FieldError id={`${id}-error`}>{error}</FieldError>
      </Field>
    </form>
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
    <FieldSet>
      <FieldLegend>{S.agent.apiSessionSettings}</FieldLegend>
      <FieldDescription>{S.agent.apiSessionSettingsHint}</FieldDescription>
      <FieldGroup>
        {/* The pickers are buttons that open panels, so each is named by a title, not a label. */}
        <Field data-invalid={loadError !== null ? true : undefined}>
          <FieldTitle>{S.chat.model}</FieldTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1 sm:max-w-sm">
              <ModelCatalogSelect
                models={models?.models ?? []}
                value={value.model}
                {...(models?.defaultModel !== undefined
                  ? { defaultModel: models.defaultModel }
                  : {})}
                onChange={(model) => void write.set({ model })}
                disabled={locked || models === null}
                variant="form"
                emptyLabel={S.company.modelProjectDefault}
              />
            </div>
            {value.model !== null && (
              <Button
                variant="ghost"
                disabled={locked}
                onClick={() => void write.set({ model: null })}
              >
                {S.company.modelClear}
              </Button>
            )}
          </div>
          <FieldError>{loadError}</FieldError>
        </Field>
        {/* The level applies to the model above (the Project default when none is set): that
            model's levels, and no field at all for a model with nothing to choose. There is no
            "unset": the server stores a level on every write (the one shown until then is the
            level a run starts from), and converts it when the model changes. */}
        {offersThinkingChoice(pickerLevels(thinkingRow)) && (
          <Field>
            <FieldTitle>{S.chat.thinkingLevel}</FieldTitle>
            <div className="min-w-0 sm:max-w-sm">
              <ThinkingLevelSelect
                variant="form"
                value={value.thinkingLevel ?? defaultThinking}
                disabled={locked}
                row={thinkingRow}
                {...(settings.thinkingLevel !== null
                  ? { storedLevel: settings.thinkingLevel }
                  : {})}
                onChange={(level) =>
                  void write.set({
                    thinkingLevel: level as NonNullable<AgentApiSettings["thinkingLevel"]>,
                  })
                }
              />
            </div>
          </Field>
        )}
        <Field>
          <FieldTitle>{S.chat.workspace}</FieldTitle>
          <div className="min-w-0 sm:max-w-sm">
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
          </div>
        </Field>
      </FieldGroup>
    </FieldSet>
  );
}
