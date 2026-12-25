/**
 * An Agent's Instructions part: AGENTS.md, and the template of its system prompt with the
 * placeholders the harness fills in. Each text is a form of its own.
 */
import type {
  AgentConfigResponse,
  AgentConfigUpdateRequest,
} from "@prismshadow/penguin-library-agent/types";
import {
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { SettingsBlock, SettingsCard } from "@prismshadow/penguin-library-setting/web/settings-kit";
import { SettingsFold } from "@prismshadow/penguin-library-setting/web/pages/fold";
import type { SaveConfig } from "./agent-runtime";
import { CardFormFooter, useCardForm } from "./agent-forms";
import { PromptArea } from "./prompt-area";

/** One text and its Save. It compares exactly: whitespace is part of a prompt. */
function TextCard({
  title,
  label,
  rows,
  tokens,
  stored,
  read,
  update,
  onSave,
}: {
  /** None where the fold around the card says it. */
  title?: string;
  label: string;
  rows: number;
  tokens?: readonly string[];
  stored: string;
  read: (res: AgentConfigResponse) => string;
  update: (text: string) => AgentConfigUpdateRequest;
  onSave: SaveConfig;
}) {
  const at = useCardForm(stored, async (text) => {
    const res = await onSave(update(text));
    return res && read(res);
  });
  return (
    <SettingsCard title={title} footer={<CardFormFooter at={at} />}>
      <SettingsBlock>
        <PromptArea
          label={label}
          rows={rows}
          value={at.form.draft}
          onChange={at.form.setDraft}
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
  return (
    <div className="flex flex-col gap-6">
      <TextCard
        title={S.agent.agentsMd}
        label={T.agentsMdLabel}
        rows={14}
        stored={data.agentsMd}
        read={(res) => res.agentsMd}
        update={(agentsMd) => ({ agentsMd })}
        onSave={onSave}
      />
      <SettingsFold
        id="agent-system-prompt"
        title={S.agent.systemPrompt}
        holds={T.systemPromptHolds}
      >
        <TextCard
          label={T.systemPromptLabel}
          rows={12}
          tokens={S.agent.placeholders.map(([token]) => token)}
          stored={data.config.systemPrompt}
          read={(res) => res.config.systemPrompt}
          update={(systemPrompt) => ({ config: { systemPrompt } })}
          onSave={onSave}
        />
        <SettingsCard title={T.placeholders}>
          <SettingsBlock>
            <DescriptionList size="sm">
              {S.agent.placeholders.map(([token, meaning]) => (
                <DescriptionListItem key={token}>
                  <DescriptionListTerm>{token}</DescriptionListTerm>
                  <DescriptionListDetails>{meaning}</DescriptionListDetails>
                </DescriptionListItem>
              ))}
            </DescriptionList>
          </SettingsBlock>
        </SettingsCard>
      </SettingsFold>
    </div>
  );
}
