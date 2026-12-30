/**
 * An Agent's Instructions part: AGENTS.md, and the template of its system prompt with the
 * placeholders the harness fills in. Each text is a form of its own.
 */
import type {
  AgentConfigResponse,
  AgentConfigUpdateRequest,
} from "@prismshadow/penguin-library-agent/types";
import { S } from "@prismshadow/penguin-web/internal";
import { SettingsBlock, SettingsCard } from "@prismshadow/penguin-library-setting/web/settings-kit";
import { SettingsFold } from "@prismshadow/penguin-library-setting/web/pages/fold";
import type { SaveConfig } from "./agent-runtime";
import { CardFormFooter, useCardForm, type CardForm } from "./agent-forms";
import { PromptArea } from "./prompt-area";
import { PlaceholdersCard } from "./prompt-fold";

/** One text's form. It compares exactly: whitespace is part of a prompt. */
const useTextForm = (
  stored: string,
  read: (res: AgentConfigResponse) => string,
  update: (text: string) => AgentConfigUpdateRequest,
  onSave: SaveConfig,
) =>
  useCardForm(stored, async (text) => {
    const res = await onSave(update(text));
    return res && read(res);
  });

/** One text and its Save. */
function TextCard({
  at,
  title,
  label,
  rows,
  tokens,
}: {
  at: CardForm<string>;
  /** None where the fold around the card says it. */
  title?: string;
  label: string;
  rows: number;
  tokens?: readonly string[];
}) {
  return (
    <SettingsCard title={title} footer={<CardFormFooter at={at} />}>
      <SettingsBlock>
        <PromptArea
          label={label}
          rows={rows}
          value={at.form.draft}
          onChange={at.form.setDraft}
          disabled={at.busy}
          {...(tokens !== undefined ? { tokens } : {})}
        />
      </SettingsBlock>
    </SettingsCard>
  );
}

export function AgentInstructions({
  data,
  onSave,
}: {
  data: AgentConfigResponse;
  onSave: SaveConfig;
}) {
  const T = S.agent.home;
  const agentsMd = useTextForm(
    data.agentsMd,
    (res) => res.agentsMd,
    (text) => ({ agentsMd: text }),
    onSave,
  );
  const systemPrompt = useTextForm(
    data.config.systemPrompt,
    (res) => res.config.systemPrompt,
    (text) => ({ config: { systemPrompt: text } }),
    onSave,
  );
  return (
    <div className="flex flex-col gap-6">
      <TextCard at={agentsMd} title={S.agent.agentsMd} label={T.agentsMdLabel} rows={14} />
      <SettingsFold
        id="agent-system-prompt"
        title={S.agent.systemPrompt}
        holds={systemPrompt.form.dirty ? T.unsavedInside : T.systemPromptHolds}
      >
        <TextCard
          at={systemPrompt}
          label={T.systemPromptLabel}
          rows={12}
          tokens={S.agent.placeholders.map(([token]) => token)}
        />
        <PlaceholdersCard placeholders={S.agent.placeholders} />
      </SettingsFold>
    </div>
  );
}
