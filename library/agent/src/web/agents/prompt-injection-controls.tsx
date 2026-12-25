/**
 * Shared enable-switch (and, where the feature has one, prompt) controls for the skills and
 * hooks switches of the Plugins tab's Skills and Hooks sub-pages and for the Vault / Schedules tabs, mirroring the Memory tab's layout: an enable switch as a
 * settings row (the kit's horizontal Field) that writes immediately (so toggling never drags an
 * unfinished prompt edit along), an Alert when the template lacks the feature's section
 * placeholder — with one-click insert, or one-click migration when the template still carries
 * the legacy hardcoded section — and the prompt as a settings FieldSet (legend with its "?", a
 * mono textarea, the placeholder reference as a DescriptionList, Reset and Save at the foot). On the three prompt features
 * the toggle and prompt govern prompt injection only — the feature itself keeps working with
 * the switch off (vault values still reach subprocesses, tasks still fire, skills stay
 * invocable). Hooks is the one switch-only feature: its packages are scripts run at the loop's
 * hook points rather than text in the context, so it supplies no prompt strings and gets the
 * card alone — and its switch does govern behavior, deciding whether a new Session assembles
 * any hooks at all.
 *
 * Exposed as a hook returning render slots because the pieces straddle the host tab's own
 * content: the switch and alert sit above it, the prompt editor below. The hook owns the config
 * state; the tab seeds it via `applyConfig` from the getAgentConfig response it loads in
 * parallel with its own data. `canEdit` carries the host tab's permission model (owner-only on
 * every tab that uses it).
 *
 * The prompt is a typed form (the settings commit model): a draft against the stored prompt
 * that only Save writes, Save live only while the two differ, Reset to put the stored text back,
 * and leaving the tab with unsaved edits asks first. The switch and the placeholder insert write
 * the config at once and move the stored prompt the draft is compared with; what is being typed
 * stays as typed.
 */
import { useCallback, useId, useRef, useState, type ReactNode, type RefObject } from "react";

import type {
  AgentConfigDto,
  AgentHooksConfigDto,
  AgentSchedulesConfigDto,
  AgentSkillsConfigDto,
  AgentVaultConfigDto,
} from "@prismshadow/penguin-library-agent/types";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Button,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Field,
  FieldContent,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  InfoPopover,
  Spinner,
  Switch,
  Textarea,
  useFormDraft,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import { toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { S, useProject, useAgentLocation, toastApiError } from "@prismshadow/penguin-web/internal";
import { Tip } from "./kit-parts";

/**
 * Where the switch sits. Every variant draws the same settings row (the kit's horizontal Field:
 * the label, its "?" and the switch); the host decides what surrounds it. Kept as a prop so a host
 * can say which it means without the row changing under it.
 */
export type ToggleRowVariant = "row" | "plain" | "card";

/**
 * A feature's on/off switch as a settings row: the label (and, where the label raises a question,
 * a "?" beside it), then the switch at the row's end. The switch is named by the label, so it
 * reads the same to a screen reader as on screen.
 */
export function FeatureSwitch({
  label,
  info,
  checked,
  onCheckedChange,
  disabled,
}: {
  label: string;
  info?: string | undefined;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled: boolean;
  variant?: ToggleRowVariant;
}) {
  const id = useId();
  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={id} info={info} infoSubject={label}>
          {label}
        </FieldLabel>
      </FieldContent>
      <Switch
        id={id}
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onCheckedChange(next)}
      />
    </Field>
  );
}

/**
 * The amber notice a template without the feature's placeholder carries: what is missing, and
 * (for whoever may write the config) the one-click fix.
 */
export function TemplateNotice({
  children,
  action,
}: {
  children: ReactNode;
  action?: { label: string; onClick: () => void } | undefined;
}) {
  return (
    <Alert variant="warning">
      <TriangleAlertIcon aria-hidden />
      <AlertDescription className="text-foreground">{children}</AlertDescription>
      {action !== undefined && (
        <AlertAction>
          <Button size="sm" variant="outline" onClick={action.onClick}>
            {action.label}
          </Button>
        </AlertAction>
      )}
    </Alert>
  );
}

/**
 * The placeholder reference under a prompt editor: each token a chip that inserts it at the
 * cursor, with what it expands to beside it.
 */
export function PlaceholderList({
  placeholders,
  onInsert,
  disabled = false,
}: {
  placeholders: ReadonlyArray<readonly string[]>;
  onInsert: (token: string) => void;
  disabled?: boolean;
}) {
  return (
    <FieldSet>
      <FieldLegend variant="label">{S.agent.placeholdersTitle}</FieldLegend>
      <DescriptionList size="sm">
        {placeholders.map(([token = "", desc]) => (
          <DescriptionListItem key={token}>
            {/* A chip holds its whole token: the term column grows to the widest one. */}
            <DescriptionListTerm className="min-w-max">
              <Tip label={S.memory.insertToken}>
                <Button
                  variant="outline"
                  size="xs"
                  disabled={disabled}
                  onClick={() => onInsert(token)}
                  className="font-mono"
                >
                  {token}
                </Button>
              </Tip>
            </DescriptionListTerm>
            <DescriptionListDetails>{desc}</DescriptionListDetails>
          </DescriptionListItem>
        ))}
      </DescriptionList>
    </FieldSet>
  );
}

/** A prompt editor's label, for a Textarea that is a Field of its own. */
export function PromptField({
  label,
  children,
  id,
}: {
  label: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <Field>
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
      </FieldContent>
      {children}
    </Field>
  );
}

/**
 * A tab's injected prompt as a settings fieldset: the legend names the section and its "?" says
 * what the placeholder expands to; the fields follow, then Reset and Save at the foot.
 */
export function PromptFieldSet({
  legend,
  info,
  actions,
  children,
}: {
  legend: string;
  info: ReactNode;
  /** Reset and Save, for whoever may write the prompt; absent for a read-only viewer. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <FieldSet>
      <FieldLegend className="flex items-center gap-1.5">
        {legend}
        <InfoPopover subject={legend}>{info}</InfoPopover>
      </FieldLegend>
      <FieldGroup>{children}</FieldGroup>
      {actions}
    </FieldSet>
  );
}

/** A prompt form's foot: Reset puts the stored text back, Save writes it; both wait for an edit. */
export function PromptActions({
  dirty,
  saving,
  onReset,
  onSave,
  saveDisabled = false,
}: {
  dirty: boolean;
  saving: boolean;
  onReset: () => void;
  onSave: () => void;
  saveDisabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button variant="outline" unchanged={!dirty} disabled={saving} onClick={onReset}>
        {S.common.reset}
      </Button>
      <Button unchanged={!dirty} disabled={saveDisabled || saving} onClick={onSave}>
        {saving && <Spinner />}
        {S.common.save}
      </Button>
    </div>
  );
}

export type PromptInjectionFeature = "skills" | "vault" | "schedules" | "hooks";

/** What every feature supplies: the switch card's label, plus the two strings a switch-only feature needs in place of the prompt section's own wording. */
interface ToggleStrings {
  enable: string;
  /** Disclosed beside the label ("?"): what the switch decides and when a change lands. Omitted where the tab's own description already says it. */
  enableHint?: string;
  /** Toast after a successful flip; defaults to the agent-config wording, whose compaction clause only fits a prompt section. */
  savedToast?: string;
}

/** Adds what a feature with an editable prompt supplies (S.skills / S.vault / S.schedule); migrate/legacyTemplate exist only where a legacy hardcoded section does. */
interface PromptInjectionStrings extends ToggleStrings {
  templateMissing: string;
  legacyTemplate?: string;
  insertPlaceholder: string;
  migrate?: string;
  promptSection: string;
  promptSectionHint: string;
  promptLabel: string;
  promptPlaceholders: ReadonlyArray<readonly [string, string]>;
}

/** The feature DTOs share this shape; everything but `enabled` is absent on the switch-only feature, and `legacySectionPresent` also on schedules (it never had a hardcoded section). */
interface SectionConfigState {
  enabled: boolean;
  prompt?: string;
  templateHasPlaceholder?: boolean;
  legacySectionPresent?: boolean;
}

/** Same contract as the Prompt tab's inserter: execCommand keeps the textarea's native undo stack, with a state-splice fallback. */
function insertPromptToken(
  ref: RefObject<HTMLTextAreaElement | null>,
  value: string,
  setValue: (next: string) => void,
  token: string,
): void {
  const el = ref.current;
  if (el) {
    el.focus();
    const inserted = document.execCommand?.("insertText", false, token);
    if (inserted) return; // onChange updates state from e.target.value
  }
  const start = el ? el.selectionStart : value.length;
  const end = el ? el.selectionEnd : value.length;
  setValue(value.slice(0, start) + token + value.slice(end));
  requestAnimationFrame(() => {
    if (!el) return;
    el.focus();
    const caret = start + token.length;
    el.setSelectionRange(caret, caret);
  });
}

export function usePromptInjection({
  agentId,
  feature,
  strings,
  canEdit,
  toggleVariant = "card",
  onConfigChanged,
}: {
  agentId: string;
  feature: PromptInjectionFeature;
  strings: ToggleStrings | PromptInjectionStrings;
  /** The host tab's permission model: false renders everything read-only (switch disabled, buttons hidden, prompt not saveable). */
  canEdit: boolean;
  /** The switch's frame: a card of its own (the default), or a row in the host's ruled list of switches. */
  toggleVariant?: ToggleRowVariant;
  /** Config writes happen here directly, so the settings page must refetch its own copy — otherwise a later Prompt-tab save from stale data would silently revert them. */
  onConfigChanged?: (() => void) | undefined;
}): {
  applyConfig: (config: AgentConfigDto) => void;
  toggleCard: ReactNode;
  alertStrip: ReactNode;
  promptSection: ReactNode;
} {
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  /** The machine the Agent lives on, where its config is written; null for this server. */
  const machineId = useAgentLocation();

  // null until the host tab's load delivers the config (the slots render nothing until then).
  const [state, setState] = useState<SectionConfigState | null>(null);
  // The prompt as typed, against the stored one (exactly: whitespace is part of a prompt). A
  // switch-only feature stores none, so its draft stays empty and never dirty; so does a
  // read-only one, whose textarea cannot be typed into.
  const prompt = useFormDraft(state?.prompt ?? "");
  const [switchBusy, setSwitchBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const promptId = useId();

  // A switch-only feature supplies no prompt strings: it renders neither the template alert
  // nor the prompt editor, and there is nothing for the placeholder endpoints to insert.
  const promptStrings: PromptInjectionStrings | null = "promptSection" in strings ? strings : null;

  // Stable so the host tab's load() can list it as a dependency without re-triggering itself.
  const applyConfig = useCallback(
    (config: AgentConfigDto) => {
      const dto:
        AgentVaultConfigDto | AgentSkillsConfigDto | AgentSchedulesConfigDto | AgentHooksConfigDto =
        config[feature];
      // The stored prompt moves with the state: a clean draft follows it, a dirty one stays.
      setState(dto);
    },
    [feature],
  );

  /** The PUT body for this feature (a computed key would widen the request type, so switch explicitly). */
  const featurePatch = (patch: { enabled?: boolean; prompt?: string }) =>
    feature === "skills"
      ? { config: { skills: patch } }
      : feature === "vault"
        ? { config: { vault: patch } }
        : feature === "schedules"
          ? { config: { schedules: patch } }
          : { config: { hooks: { enabled: patch.enabled } } };

  const toggleEnabled = async (next: boolean) => {
    if (!projectId) return;
    setSwitchBusy(true);
    try {
      const res = await api.putAgentConfig(
        projectId,
        agentId,
        featurePatch({ enabled: next }),
        machineId,
      );
      applyConfig(res.config);
      toastSuccess(strings.savedToast ?? S.agent.savedTakesEffect);
      onConfigChanged?.();
    } catch (e) {
      toastApiError(e);
    } finally {
      setSwitchBusy(false);
    }
  };

  /** One idempotent config write: migrates the legacy section when present, else inserts the placeholder. */
  const insertPlaceholder = async () => {
    if (!projectId) return;
    const insert =
      feature === "skills"
        ? api.insertSkillsPlaceholder
        : feature === "vault"
          ? api.insertVaultPlaceholder
          : feature === "schedules"
            ? api.insertSchedulesPlaceholder
            : null;
    // Only the alert strip calls this, and a switch-only feature has no alert strip.
    if (insert === null) return;
    try {
      const dto = await insert(projectId, agentId, machineId);
      setState(dto);
      toastSuccess(S.agent.savedTakesEffect);
      onConfigChanged?.();
    } catch (e) {
      toastApiError(e);
    }
  };

  /** Saves the prompt through the ordinary config write; a refusal keeps it as typed. */
  const savePrompt = async () => {
    if (!projectId || !prompt.dirty || saving) return;
    setSaving(true);
    try {
      await prompt.save(async (draft) => {
        const res = await api.putAgentConfig(
          projectId,
          agentId,
          featurePatch({ prompt: draft }),
          machineId,
        );
        applyConfig(res.config);
        const dto = res.config[feature];
        return "prompt" in dto ? dto.prompt : "";
      });
      toastSuccess(S.agent.savedTakesEffect);
      onConfigChanged?.();
    } catch (e) {
      toastApiError(e);
    } finally {
      setSaving(false);
    }
  };

  const toggleCard = state !== null && (
    <FeatureSwitch
      variant={toggleVariant}
      label={strings.enable}
      info={strings.enableHint}
      checked={state.enabled}
      onCheckedChange={(v) => void toggleEnabled(v)}
      disabled={switchBusy || !canEdit}
    />
  );

  // Legacy templates get the migration wording (and the legacy strings always exist for the
  // features that can report legacySectionPresent); everything else gets the plain insert.
  const legacy = state?.legacySectionPresent === true;
  const alertStrip = promptStrings !== null && state !== null && !state.templateHasPlaceholder && (
    <TemplateNotice
      action={
        canEdit
          ? {
              label: legacy
                ? (promptStrings.migrate ?? promptStrings.insertPlaceholder)
                : promptStrings.insertPlaceholder,
              onClick: () => void insertPlaceholder(),
            }
          : undefined
      }
    >
      {legacy
        ? (promptStrings.legacyTemplate ?? promptStrings.templateMissing)
        : promptStrings.templateMissing}
    </TemplateNotice>
  );

  const promptSection = promptStrings !== null && state !== null && (
    <PromptFieldSet
      legend={promptStrings.promptSection}
      info={promptStrings.promptSectionHint}
      actions={
        canEdit && (
          <PromptActions
            dirty={prompt.dirty}
            saving={saving}
            onReset={prompt.reset}
            onSave={() => void savePrompt()}
          />
        )
      }
    >
      <PromptField label={promptStrings.promptLabel} id={promptId}>
        <Textarea
          id={promptId}
          ref={promptRef}
          rows={12}
          readOnly={!canEdit}
          value={prompt.draft}
          onChange={(e) => prompt.setDraft(e.target.value)}
          className="font-mono text-xs"
        />
      </PromptField>
      {/* Placeholder reference, the Prompt/Memory tab convention: a token inserts at the cursor. */}
      <PlaceholderList
        placeholders={promptStrings.promptPlaceholders}
        disabled={!canEdit}
        onInsert={(token) => insertPromptToken(promptRef, prompt.draft, prompt.setDraft, token)}
      />
    </PromptFieldSet>
  );

  return { applyConfig, toggleCard, alertStrip, promptSection };
}
