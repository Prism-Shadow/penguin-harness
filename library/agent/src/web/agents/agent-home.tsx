/**
 * An Agent's own page, before any of its parts: what waits for the person first, then what the
 * Agent can do and holds, one row a part with how it stands, its last conversations, its cost, and
 * under Advanced what changes the Agent as a whole. A row opens its part (`?tab=`).
 */
import { Fragment, useEffect, useState } from "react";
import type { ReactNode } from "react";
import type {
  AgentAuthor,
  AgentConfigResponse,
  AgentSummary,
} from "@prismshadow/penguin-library-agent/types";
import {
  Button,
  Skeleton,
  SettingsHero,
  SettingsHeroActions,
  SettingsHeroDescription,
  SettingsHeroMedia,
  SettingsHeroTitle,
  AgentAvatar,
  type KindColor,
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
  PackageIcon,
  RotateCcwIcon,
  CoinsIcon,
  UploadIcon,
  UserPenIcon,
  WrenchIcon,
} from "kubai-icons-react/line";
import * as api from "@prismshadow/penguin-web/internal";
import { S, formatMoney, useAgentLocation, useTheme } from "@prismshadow/penguin-web/internal";
import {
  SettingsCard,
  SettingsLinkRow,
  SettingsRow,
  SettingsSelectRow,
  type RowIcon,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { SettingsFold } from "@prismshadow/penguin-library-setting/web/pages/fold";
import { AgentIdentityCard } from "./agent-overview-fields";
import {
  ConversationRow,
  hasMessages,
  readConversations,
  type Conversation,
} from "./agent-conversations";
import { AGENT_AUTHORS } from "./agent-groups";
import { kernelTabLabel } from "./kernel-labels";

/** The rows of the last conversations. */
const RECENT = 3;

/** How many are read for them: those without a message are left out. */
const RECENT_READ = 12;

/** The days the cost counts, today included, as the row's line says. */
const COST_DAYS = 30;

/** The calendar day `ago` days back, as YYYY-MM-DD where the person is. */
const day = (ago: number): string => {
  const at = new Date();
  at.setDate(at.getDate() - ago);
  return at.toLocaleDateString("sv-SE");
};

/** Facts joined by commas: a line ends only between two of them, never inside "3 updates". */
function Facts({ text }: { text: string }) {
  const facts = text.split(/(?<=，)|(?<=,) /);
  return (
    <span>
      {facts.map((fact, i) => (
        <Fragment key={i}>
          <span className="whitespace-nowrap">{fact}</span>
          {i < facts.length - 1 && (fact.endsWith(",") ? " " : <wbr />)}
        </Fragment>
      ))}
    </span>
  );
}

/** A row's value, and what it says in a card too narrow to show the whole on one line. */
function ByRoom({ whole, short }: { whole: string; short: string }) {
  return (
    <>
      <span className="@max-md:hidden">
        <Facts text={whole} />
      </span>
      <span className="@md:hidden">
        <Facts text={short} />
      </span>
    </>
  );
}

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
  /** The list's row: the counts. Absent until a machine's list is read: no count is shown then. */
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
  const { currency } = useTheme();
  const machineId = useAgentLocation();
  /** Null until the answer; undefined when there was none, and only the way to them all is shown. */
  const [recent, setRecent] = useState<Conversation[] | null | undefined>(null);
  const [cost, setCost] = useState<{ cost: number | null; requests: number } | null>(null);

  useEffect(() => {
    let on = true;
    readConversations(projectId, agentId, machineId, RECENT_READ)
      .then((sessions) => on && setRecent(sessions.filter(hasMessages).slice(0, RECENT)))
      .catch(() => on && setRecent(undefined));
    // The usage of a machine's Agent is that machine's own.
    if (machineId === null)
      api
        .getUsage(projectId, { groupBy: "date", agentId, from: day(COST_DAYS - 1), to: day(0) })
        .then((res) => on && setCost(res.summary.total))
        .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [projectId, agentId, machineId]);

  const thinking = config.model?.thinkingLevel;
  const instructions = data.agentsMd.trim();
  const instructionLines = instructions === "" ? 0 : instructions.split("\n").length;
  /** Holds the room of a value of the Agents' list until that is read: then it comes, and no row moves. */
  const coming = <Skeleton className="w-14">0</Skeleton>;
  const plugins = summary ? (
    <Facts
      text={T.pluginsHint(
        summary.pluginCount,
        summary.skillCount,
        summary.hookCount,
        summary.workbenchCount,
        summary.pluginUpdates.length,
      )}
    />
  ) : (
    coming
  );
  /**
   * The rows in four kinds, a color each: what it is told and how it runs, what it can use, what it
   * keeps, and what starts it besides a chat.
   */
  const row = (tab: string, color: KindColor, icon: RowIcon, label: string, value?: ReactNode) => (
    <SettingsLinkRow
      chevron
      icon={icon}
      color={color}
      label={label}
      value={value}
      to={partPath(tab)}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <SettingsHero>
        <SettingsHeroMedia>
          <AgentAvatar id={agentId} src={picture} size="lg" />
        </SettingsHeroMedia>
        <SettingsHeroTitle>{config.name || agentId}</SettingsHeroTitle>
        {config.description && (
          <SettingsHeroDescription>{config.description}</SettingsHeroDescription>
        )}
        <SettingsHeroActions>
          <Button size="sm" onClick={onNewChat}>
            {S.chat.newSessionMenu}
          </Button>
          <Button size="sm" variant="outline" onClick={onEdit}>
            {T.edit}
          </Button>
        </SettingsHeroActions>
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
      <SettingsCard>
        {row(
          "prompt",
          "blue",
          FileTextIcon,
          S.agent.tabPrompt,
          <ByRoom
            whole={T.instructionsHint(instructionLines)}
            short={T.instructionsShort(instructionLines)}
          />,
        )}
        {row(
          "tools",
          "violet",
          WrenchIcon,
          S.agent.tabTools,
          <Facts text={T.toolsHint(config.toolsBuiltin.length, config.mcpServers.length)} />,
        )}
        {row("plugins", "violet", BlocksIcon, S.agent.tabPlugins, plugins)}
        {row(
          "runtime",
          "blue",
          GaugeIcon,
          S.agent.tabRuntime,
          <ByRoom
            whole={T.limitsHint(thinking && S.chat.thinkingLevelNames[thinking], config.maxTurns)}
            short={T.turnsShort(config.maxTurns)}
          />,
        )}
      </SettingsCard>
      <SettingsCard>
        {row(
          "memory",
          "pink",
          BrainIcon,
          S.agent.tabMemory,
          config.memory.enabled ? (summary ? T.memoryHint(summary.memoryCount) : coming) : T.off,
        )}
        {row(
          "vault",
          "pink",
          KeyRoundIcon,
          S.agent.tabVault,
          summary ? T.keysHint(summary.vaultKeyCount) : coming,
        )}
        {row(
          "schedules",
          "teal",
          AlarmClockIcon,
          S.agent.tabSchedules,
          summary ? T.schedulesHint(summary.scheduleCount) : coming,
        )}
        {row(
          "api",
          "teal",
          CodeIcon,
          S.agent.tabApi,
          summary ? (summary.apiEnabled ? T.on : T.off) : coming,
        )}
      </SettingsCard>
      <SettingsCard title={T.conversations}>
        {recent === null &&
          Array.from({ length: RECENT }, (_, i) => (
            <SettingsRow key={i} label={<Skeleton className="w-40">A</Skeleton>} />
          ))}
        {recent?.map((session) => (
          <ConversationRow key={session.sessionId} session={session} />
        ))}
        {recent?.length === 0 ? (
          <SettingsRow label={T.noConversations} />
        ) : (
          <SettingsLinkRow chevron label={T.allConversations} to={partPath("conversations")} />
        )}
      </SettingsCard>
      {machineId === null && (
        <SettingsCard>
          <SettingsLinkRow
            chevron
            icon={CoinsIcon}
            label={T.cost}
            description={cost ? T.costHint(COST_DAYS, cost.requests) : undefined}
            value={cost ? formatMoney(cost.cost, currency) : undefined}
            to={`/usage?agentId=${encodeURIComponent(agentId)}&range=${COST_DAYS}d`}
          />
        </SettingsCard>
      )}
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
          {config.kernelVersion !== null && (
            <SettingsRow
              icon={CloudCheckIcon}
              label={T.defaults}
              description={config.kernelOutdated ? T.updateTitle : T.defaultsLatest}
            >
              <span className="text-sm text-muted-foreground">{config.kernelVersion}</span>
            </SettingsRow>
          )}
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
