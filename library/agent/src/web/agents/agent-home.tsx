/**
 * An Agent's own page, before any of its parts: what waits for the person first, then what the
 * Agent can do and holds, one row a part with how it stands, its last conversations, its cost, and
 * under Advanced what changes the Agent as a whole. A row opens its part (`?tab=`).
 */
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type {
  AgentAuthor,
  AgentConfigResponse,
  AgentSummary,
} from "@prismshadow/penguin-library-agent/types";
import {
  Button,
  SettingsHero,
  SettingsHeroDescription,
  SettingsHeroMedia,
  SettingsHeroTitle,
  AgentAvatar,
} from "@prismshadow/penguin-kit";
import {
  AlarmClockIcon,
  BlocksIcon,
  BrainIcon,
  CloudCheckIcon,
  CloudDownloadIcon,
  CodeIcon,
  FileTextIcon,
  GaugeIcon,
  KeyRoundIcon,
  MessageSquareIcon,
  PackageIcon,
  RotateCcwIcon,
  CoinsIcon,
  UploadIcon,
  UserPenIcon,
  WrenchIcon,
} from "kubai-icons-react/line";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  formatMoney,
  formatRelativeShort,
  useAgentLocation,
  useLocale,
  useTheme,
} from "@prismshadow/penguin-web/internal";
import {
  SettingsCard,
  SettingsLinkRow,
  SettingsRow,
  SettingsSelectRow,
  type RowIcon,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { SettingsFold } from "@prismshadow/penguin-library-setting/web/pages/fold";
import { AgentIdentityCard } from "./agent-overview-fields";
import { AGENT_AUTHORS } from "./agent-groups";
import { kernelTabLabel } from "./kernel-labels";

/** The rows of the last conversations. */
const RECENT = 3;

type Recent = Awaited<ReturnType<typeof api.listSessions>>["sessions"][number];

export function AgentHome({
  data,
  summary,
  projectId,
  agentId,
  partPath,
  picture,
  onNewChat,
  kept,
  onEdit,
  isOwner,
  onAuthor,
  onKernelUpdate,
  onExport,
  onReplace,
  onReset,
}: {
  data: AgentConfigResponse;
  /** The list's row: the counts. Absent for a moment on a machine's Agent. */
  summary: AgentSummary | undefined;
  projectId: string;
  agentId: string;
  partPath: (tab: string) => string;
  picture: string | undefined;
  onNewChat: () => void;
  /** The parts the last update left alone because they were changed by hand. */
  kept: readonly string[];
  onEdit: () => void;
  isOwner: boolean;
  onAuthor: (author: AgentAuthor) => void;
  onKernelUpdate: () => void;
  onExport: () => void;
  onReplace: () => void;
  onReset: () => void;
}) {
  const T = S.agent.home;
  const { config } = data;
  const { locale } = useLocale();
  const { currency } = useTheme();
  const machineId = useAgentLocation();
  const [recent, setRecent] = useState<Recent[] | null>(null);
  const [cost, setCost] = useState<{ cost: number | null; requests: number } | null>(null);

  useEffect(() => {
    let on = true;
    api
      .listSessions(
        projectId,
        agentId,
        { limit: RECENT, order: "activity", category: "active" },
        machineId,
      )
      .then((res) => on && setRecent(res.sessions.slice(0, RECENT)))
      .catch(() => on && setRecent([]));
    if (machineId === null)
      api
        .getUsage(projectId, { groupBy: "date", agentId })
        .then((res) => on && setCost(res.summary.total))
        .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [projectId, agentId, machineId]);

  const tools = config.toolsBuiltin;
  const writing = tools.filter((t) => t.permission !== "r").length;
  const updates = summary?.pluginUpdates.length ?? 0;
  const thinking = config.model?.thinkingLevel;
  const row = (
    tab: string,
    icon: RowIcon,
    label: string,
    description: ReactNode,
    value?: ReactNode,
  ) => (
    <SettingsLinkRow
      icon={icon}
      label={label}
      description={description}
      value={value}
      to={partPath(tab)}
      action={S.common.open}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <SettingsHero className="pb-1">
        <SettingsHeroMedia>
          <AgentAvatar id={agentId} src={picture} size="lg" />
        </SettingsHeroMedia>
        <SettingsHeroTitle>{config.name || agentId}</SettingsHeroTitle>
        {config.description && (
          <SettingsHeroDescription>{config.description}</SettingsHeroDescription>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button size="sm" onClick={onNewChat}>
            {S.chat.newSessionMenu}
          </Button>
          <Button size="sm" variant="outline" onClick={onEdit}>
            {T.edit}
          </Button>
        </div>
      </SettingsHero>
      {config.kernelOutdated && (
        <SettingsCard>
          <SettingsRow
            icon={CloudDownloadIcon}
            label={T.updateTitle}
            description={T.updateHint(config.kernelVersion, config.kernelLatest)}
          >
            <Button size="sm" variant="outline" onClick={onKernelUpdate}>
              {T.update}
            </Button>
          </SettingsRow>
        </SettingsCard>
      )}
      {kept.length > 0 && (
        <SettingsCard>
          <SettingsRow
            icon={CloudCheckIcon}
            label={T.updated}
            description={T.keptParts(kept.map(kernelTabLabel).join(S.agent.kernelListSeparator))}
          />
        </SettingsCard>
      )}
      <SettingsCard title={T.can}>
        {row("prompt", FileTextIcon, S.agent.tabPrompt, T.instructionsHint)}
        {row(
          "tools",
          WrenchIcon,
          S.agent.tabTools,
          T.toolsHint(tools.length, writing, config.mcpServers.length),
        )}
        {row(
          "plugins",
          BlocksIcon,
          S.agent.tabPlugins,
          summary &&
            T.pluginsHint(
              summary.pluginCount,
              summary.skillCount,
              summary.hookCount,
              summary.workbenchCount,
            ),
          updates > 0 ? S.todo.countUpdates(updates) : undefined,
        )}
        {row(
          "runtime",
          GaugeIcon,
          T.limits,
          T.limitsHint(thinking && S.chat.thinkingLevelNames[thinking], config.maxTurns),
        )}
      </SettingsCard>
      <SettingsCard title={T.holds}>
        {row(
          "memory",
          BrainIcon,
          S.agent.tabMemory,
          config.memory.enabled ? T.memoryHint(summary?.memoryCount ?? 0) : T.off,
        )}
        {row("vault", KeyRoundIcon, S.agent.tabVault, T.keysHint(summary?.vaultKeyCount ?? 0))}
      </SettingsCard>
      <SettingsCard title={T.runs}>
        {row(
          "schedules",
          AlarmClockIcon,
          S.agent.tabSchedules,
          T.schedulesHint(summary?.scheduleCount ?? 0),
        )}
        {row("api", CodeIcon, "API", summary?.apiEnabled ? T.apiOn : T.apiOff)}
      </SettingsCard>
      <SettingsCard title={T.recent}>
        {recent?.map((s) => (
          <SettingsLinkRow
            key={s.sessionId}
            icon={MessageSquareIcon}
            label={s.title ?? S.chat.newSessionMenu}
            value={formatRelativeShort(s.lastActiveAt, locale)}
            to={`/chat/${s.sessionId}`}
            action={S.common.open}
          />
        ))}
        {recent?.length === 0 && <SettingsRow label={T.noRecent} />}
        {machineId === null && (
          <SettingsLinkRow
            icon={CoinsIcon}
            label={T.cost}
            description={cost ? T.costHint(cost.requests) : undefined}
            value={cost ? formatMoney(cost.cost, currency) : undefined}
            to={`/usage?agentId=${encodeURIComponent(agentId)}`}
            action={S.common.open}
          />
        )}
      </SettingsCard>
      <SettingsFold id="agent-advanced" title={S.settingsPage.advanced} holds={T.advancedHolds}>
        <AgentIdentityCard data={data} agentId={agentId}>
          <SettingsSelectRow<AgentAuthor>
            icon={UserPenIcon}
            label={S.agent.authorLabel}
            description={T.authorHint}
            value={config.author ?? "user"}
            options={AGENT_AUTHORS.map((value) => ({ value, label: S.agent.authors[value] }))}
            onChange={onAuthor}
          />
        </AgentIdentityCard>
        <SettingsCard>
          <SettingsRow
            icon={PackageIcon}
            label={T.exportTitle(config.version)}
            description={T.exportHint}
          >
            <Button size="sm" variant="outline" onClick={onExport}>
              {S.agent.exportOpen}
            </Button>
          </SettingsRow>
          {isOwner && (
            <SettingsRow icon={UploadIcon} label={T.replaceTitle} description={T.replaceHint}>
              <Button size="sm" variant="outline" onClick={onReplace}>
                {T.replace}
              </Button>
            </SettingsRow>
          )}
          <SettingsRow icon={RotateCcwIcon} label={T.reset} description={T.resetHint}>
            <Button size="sm" variant="destructive" onClick={onReset}>
              {T.resetAction}
            </Button>
          </SettingsRow>
        </SettingsCard>
      </SettingsFold>
    </div>
  );
}
