/**
 * Settings › Server › Agent API (admin only): the switch over every Agent's public API. Off, every
 * request to it is refused; each Agent's own switch, approval mode and keys are kept.
 */
import { S } from "@prismshadow/penguin-web/internal";
import { WebhookIcon } from "kubai-icons-react/line";
import type { ReadServerSettings } from "./server-settings";
import { ServerSwitchCard } from "./server-switch";

export function AgentApiSection({ read }: { read: ReadServerSettings }) {
  const words = S.settings;
  return (
    <ServerSwitchCard
      read={read}
      setting="agentApiEnabled"
      unread
      failed="the Agent API could not be switched"
      title={S.settingsPage.sections.agentApi}
      description={S.settingsPage.scopeServer}
      footnote={S.settingsPage.agentApiPerAgent}
      row={{
        anchor: "agent-api",
        icon: WebhookIcon,
        label: words.agentApiToggle,
        description: words.agentApiHint,
      }}
      off={{
        title: words.agentApiOffTitle,
        body: words.agentApiOffConfirm,
        confirm: words.agentApiOff,
      }}
    />
  );
}
