/**
 * What the parts of an Agent that reach its prompt have in common (Skills, keys, schedules; hooks
 * have the switch alone): a card with the switch, which writes at once; a notice when the template
 * lacks the part's placeholder, with the one press that puts it in or moves an old hardcoded section
 * over; and, folded at the end of the page, the text the model is told (`PromptFold`).
 *
 * For the three with a text the switch decides only what the model is told: keys still reach the
 * shell, tasks still run, Skills can still be asked for. The hooks' switch decides whether a new
 * Session runs any.
 *
 * A hook that hands out its pieces, because the part's own rows stand between them. It holds the
 * config's state; the part gives it the config it reads beside its own rows (`applyConfig`).
 * `canEdit` is the part's permission: false shows everything and changes nothing.
 */
import { useCallback, useState, type ReactNode } from "react";

import type {
  AgentConfigDto,
  AgentHooksConfigDto,
  AgentSchedulesConfigDto,
  AgentSkillsConfigDto,
  AgentVaultConfigDto,
} from "@prismshadow/penguin-library-agent/types";
import { Alert, AlertAction, AlertDescription, Button, toast } from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import * as api from "@prismshadow/penguin-web/internal";
import { S, useProject, useAgentLocation, toastApiError } from "@prismshadow/penguin-web/internal";
import {
  SettingsBlock,
  SettingsCard,
  SettingsSwitchRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { CardFormFooter, useCardForm } from "./agent-forms";
import { PromptArea } from "./prompt-area";
import { PromptFold } from "./prompt-fold";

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

export type PromptInjectionFeature = "skills" | "vault" | "schedules" | "hooks";

/** What every feature supplies: the switch card's label, plus the two strings a switch-only feature needs in place of the prompt section's own wording. */
interface ToggleStrings {
  enable: string;
  /** Under the label: what the switch decides and when a change lands.  */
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

export function usePromptInjection({
  agentId,
  feature,
  strings,
  canEdit,
  onConfigChanged,
}: {
  agentId: string;
  feature: PromptInjectionFeature;
  strings: ToggleStrings | PromptInjectionStrings;
  /** The host tab's permission model: false renders everything read-only (switch disabled, buttons hidden, prompt not saveable). */
  canEdit: boolean;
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
  const [switchBusy, setSwitchBusy] = useState(false);

  // A switch-only feature supplies no prompt strings: it renders neither the template alert
  // nor the prompt editor, and there is nothing for the placeholder endpoints to insert.
  const promptStrings: PromptInjectionStrings | null = "promptSection" in strings ? strings : null;

  // Stable so the host tab's load() can list it as a dependency without re-triggering itself.
  const applyConfig = useCallback(
    (config: AgentConfigDto) => {
      const dto:
        AgentVaultConfigDto | AgentSkillsConfigDto | AgentSchedulesConfigDto | AgentHooksConfigDto =
        config[feature];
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
      toast.success(strings.savedToast ?? S.agent.savedTakesEffect);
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
      toast.success(S.agent.savedTakesEffect);
      onConfigChanged?.();
    } catch (e) {
      toastApiError(e);
    }
  };

  // Compared exactly: whitespace is part of a prompt. A switch-only feature stores none, and its
  // draft stays empty.
  const prompt = useCardForm(state?.prompt ?? "", async (text) => {
    if (!projectId) return null;
    try {
      const res = await api.putAgentConfig(
        projectId,
        agentId,
        featurePatch({ prompt: text }),
        machineId,
      );
      applyConfig(res.config);
      toast.success(S.agent.savedTakesEffect);
      onConfigChanged?.();
      const dto = res.config[feature];
      return "prompt" in dto ? dto.prompt : "";
    } catch (e) {
      toastApiError(e);
      return null;
    }
  });

  const toggleCard = state !== null && (
    <SettingsCard>
      <SettingsSwitchRow
        label={strings.enable}
        description={strings.enableHint}
        checked={state.enabled}
        onChange={(v) => void toggleEnabled(v)}
        disabled={switchBusy || !canEdit}
      />
    </SettingsCard>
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
    <PromptFold
      id={`agent-${feature}-prompt`}
      title={promptStrings.promptSection}
      unsaved={prompt.form.dirty}
      hint={promptStrings.promptSectionHint}
      placeholders={promptStrings.promptPlaceholders}
      footer={canEdit && <CardFormFooter at={prompt} />}
    >
      <SettingsBlock>
        <PromptArea
          label={promptStrings.promptLabel}
          rows={12}
          readOnly={!canEdit}
          tokens={promptStrings.promptPlaceholders.map(([token]) => token)}
          value={prompt.form.draft}
          onChange={prompt.form.setDraft}
        />
      </SettingsBlock>
    </PromptFold>
  );

  return { applyConfig, toggleCard, alertStrip, promptSection };
}
