/**
 * An Agent's Runtime part: the limits of a task, and what happens when a conversation outgrows its
 * context. Each card is a form of its own, saved by the row that unfolds at its foot, and sends
 * only what changed in it.
 */
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import type {
  AgentConfigResponse,
  AgentConfigUpdateRequest,
} from "@prismshadow/penguin-library-agent/types";
import { Input } from "@prismshadow/penguin-kit";
import { useFormDraft } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  ThinkingLevelSelect,
  effectiveThinkingLevel,
  toastApiError,
  useAgentLocation,
} from "@prismshadow/penguin-web/internal";
import {
  SettingsBlock,
  SettingsCard,
  SettingsFormFooter,
  SettingsRow,
  SettingsSelectRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { PromptArea } from "./prompt-area";
import {
  HANDOFF_NOTE_PLACEHOLDERS,
  REMINDER_PLACEHOLDERS,
  normalizeRuntime,
  runtimeDraftOf,
  runtimeErrors,
  runtimeUpdateOf,
  type RuntimeDraft,
  type RuntimeNumberField,
} from "./runtime-form";

export type SaveConfig = (update: AgentConfigUpdateRequest) => Promise<AgentConfigResponse | null>;

/** What each card holds: its Save answers for these alone. */
const TASK_FIELDS = ["maxTurns", "maxTokens", "timeoutMs", "thinkingLevel"] as const;
const CONTEXT_FIELDS = [
  "maxContextLength",
  "maxSessionTurns",
  "mode",
  "maxRounds",
  "prompt",
  "reminder",
  "handoffNote",
] as const;

/** `from` with only `fields` of `draft` laid over it. */
const withFields = (
  from: RuntimeDraft,
  draft: RuntimeDraft,
  fields: readonly (keyof RuntimeDraft)[],
): RuntimeDraft => ({ ...from, ...Object.fromEntries(fields.map((f) => [f, draft[f]])) });

const NOTHING = runtimeDraftOf({} as AgentConfigResponse["config"]);

/**
 * One card's form over the stored config: its draft, and its Save, which sends only what differs in
 * the card's own fields. The other card may have saved since this draft was begun, so what the draft
 * holds of the other's fields is old and never read.
 */
function useRuntimeForm(
  data: AgentConfigResponse,
  onSave: SaveConfig,
  fields: readonly (keyof RuntimeDraft)[],
) {
  const form = useFormDraft(runtimeDraftOf(data.config), {
    normalize: (draft) => normalizeRuntime(withFields(NOTHING, draft, fields)),
  });
  const own = withFields(form.baseline, form.draft, fields);
  const errors = runtimeErrors(own, form.baseline);
  const [busy, setBusy] = useState(false);
  // Checked on Save; after the first press, as the fields change.
  const [submitted, setSubmitted] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const errorOf = (field: RuntimeNumberField): string | undefined => {
    const error = submitted ? errors?.[field] : undefined;
    if (error === undefined) return undefined;
    if (error === "cannotClear") return S.agent.numberCannotClear;
    return field === "maxRounds" ? S.agent.maxRoundsInvalid : S.agent.numberInvalid;
  };
  const submit = async () => {
    setSubmitted(true);
    if (errors !== null) {
      requestAnimationFrame(() =>
        card.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    setBusy(true);
    try {
      const res = await onSave({ config: runtimeUpdateOf(own, form.baseline) });
      if (res !== null) form.adopt(runtimeDraftOf(res.config));
    } finally {
      setBusy(false);
    }
  };
  const footer = (
    <SettingsFormFooter
      dirty={form.dirty}
      busy={busy}
      onReset={() => {
        form.reset();
        setSubmitted(false);
      }}
      onSave={() => void submit()}
      saveLabel={S.common.save}
      resetLabel={S.common.reset}
    />
  );
  return { form, busy, card, errorOf, footer };
}

type RuntimeForm = ReturnType<typeof useRuntimeForm>;

/** A whole number and its unit's hint; the box keeps what is typed, right or wrong. */
function NumberRow({
  at,
  field,
  label,
  description,
}: {
  at: RuntimeForm;
  field: RuntimeNumberField;
  label: string;
  description: ReactNode;
}) {
  const id = useId();
  const error = at.errorOf(field);
  return (
    <SettingsRow label={label} labelFor={id} description={description} error={error}>
      {(describedBy) => (
        <div data-field className="w-32 max-w-full @max-lg:w-full">
          <Input
            id={id}
            inputMode="numeric"
            value={at.form.draft[field]}
            disabled={at.busy}
            aria-describedby={describedBy}
            aria-invalid={error !== undefined || undefined}
            onChange={(e) => at.form.patch({ [field]: e.target.value } as Partial<RuntimeDraft>)}
          />
        </div>
      )}
    </SettingsRow>
  );
}
export function AgentRuntime({
  data,
  onSave,
  projectId,
}: {
  data: AgentConfigResponse;
  onSave: SaveConfig;
  projectId: string;
}) {
  const machineId = useAgentLocation();
  const [projectThinking, setProjectThinking] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    setProjectThinking(null);
    void api.getChatDefaults(projectId, machineId).then(
      (res) => on && setProjectThinking(effectiveThinkingLevel("", res.thinkingLevel)),
      (error: unknown) => on && toastApiError(error),
    );
    return () => {
      on = false;
    };
  }, [projectId, machineId]);
  const { model, compaction } = data.config;
  const task = useRuntimeForm(data, onSave, TASK_FIELDS);
  const context = useRuntimeForm(data, onSave, CONTEXT_FIELDS);
  return (
    <div className="flex flex-col gap-6">
      <div ref={task.card}>
        <SettingsCard title={S.agent.home.task} footer={task.footer}>
          <NumberRow
            at={task}
            field="maxTurns"
            label={S.agent.maxTurns}
            description={S.agent.maxTurnsHint}
          />
          <NumberRow
            at={task}
            field="maxTokens"
            label={S.agent.maxTokens}
            description={S.agent.maxTokensHint}
          />
          <NumberRow
            at={task}
            field="timeoutMs"
            label={S.agent.timeoutMs}
            description={S.agent.timeoutMsHint}
          />
          <SettingsRow label={S.chat.thinkingLevel}>
            <ThinkingLevelSelect
              variant="form"
              value={task.form.draft.thinkingLevel || projectThinking}
              onChange={(thinkingLevel) => task.form.patch({ thinkingLevel })}
              disabled={task.busy}
              {...(model?.thinkingLevel !== undefined ? { storedLevel: model.thinkingLevel } : {})}
            />
          </SettingsRow>
        </SettingsCard>
      </div>
      <div ref={context.card}>
        <SettingsCard title={S.agent.compaction} footer={context.footer}>
          <NumberRow
            at={context}
            field="maxContextLength"
            label={S.agent.maxContextLength}
            description={S.agent.maxContextLengthHint}
          />
          <NumberRow
            at={context}
            field="maxSessionTurns"
            label={S.agent.maxSessionTurns}
            description={S.agent.maxSessionTurnsHint}
          />
          <SettingsSelectRow<string>
            label={S.agent.compactionMode}
            description={
              S.agent.compactionModeOptions.find(
                ([mode]) => mode === (context.form.draft.mode || "summarize"),
              )?.[1]
            }
            value={context.form.draft.mode || "summarize"}
            options={S.agent.compactionModeOptions.map(([value]) => ({
              value,
              label: S.agent.compactionModeNames[value] ?? value,
            }))}
            onChange={(mode) => context.form.patch({ mode })}
          />
          {/* A machine on an older server reports none of the three below: an edit would be dropped. */}
          {compaction?.maxRounds !== undefined && (
            <NumberRow
              at={context}
              field="maxRounds"
              label={S.agent.maxRounds}
              description={S.agent.maxRoundsHint}
            />
          )}
          <SettingsBlock>
            <PromptArea
              label={S.agent.compactionPrompt}
              rows={4}
              value={context.form.draft.prompt}
              onChange={(prompt) => context.form.patch({ prompt })}
            />
          </SettingsBlock>
          {compaction?.reminder !== undefined && (
            <SettingsBlock>
              <PromptArea
                label={S.agent.compactionReminder}
                info={S.agent.compactionReminderInfo}
                hint={S.agent.compactionReminderHint}
                tokens={REMINDER_PLACEHOLDERS}
                rows={2}
                value={context.form.draft.reminder}
                onChange={(reminder) => context.form.patch({ reminder })}
              />
            </SettingsBlock>
          )}
          {compaction?.handoffNote !== undefined && (
            <SettingsBlock>
              <PromptArea
                label={S.agent.compactionHandoffNote}
                info={S.agent.compactionHandoffNoteInfo}
                hint={S.agent.compactionHandoffNoteHint}
                tokens={HANDOFF_NOTE_PLACEHOLDERS}
                rows={4}
                value={context.form.draft.handoffNote}
                onChange={(handoffNote) => context.form.patch({ handoffNote })}
              />
            </SettingsBlock>
          )}
        </SettingsCard>
      </div>
    </div>
  );
}
