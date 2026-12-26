import type { ReactNode } from "react";
import type { AgentConfigResponse } from "@prismshadow/penguin-library-agent/types";
import { CopyButton } from "@prismshadow/penguin-kit";
import { FolderIcon, HashIcon } from "kubai-icons-react/line";
import { S } from "@prismshadow/penguin-web/internal";
import { SettingsCard, SettingsRow } from "@prismshadow/penguin-library-setting/web/settings-kit";
import { Tip } from "./kit-parts";

/** What names an Agent to a program: its id and its folder, each with a copy; further rows after them. */
export function AgentIdentityCard({
  data,
  agentId,
  children,
}: {
  data: AgentConfigResponse;
  agentId: string;
  children?: ReactNode;
}) {
  const T = S.agent.home;
  const copy = (value: string, label: string) => (
    <Tip label={label}>
      <CopyButton value={value} aria-label={label} size="icon-sm" />
    </Tip>
  );
  return (
    <SettingsCard>
      <SettingsRow icon={HashIcon} label={S.agent.id} description={agentId}>
        {copy(agentId, T.copyId)}
      </SettingsRow>
      <SettingsRow icon={FolderIcon} label={T.folder} description={data.stateDir}>
        {copy(data.stateDir, T.copyFolder)}
      </SettingsRow>
      {children}
    </SettingsCard>
  );
}
