import { useNavigate } from "react-router";
import type { AgentConfigResponse, AgentSummary } from "@prismshadow/penguin-library-agent/types";
import {
  AgentAvatar,
  Button,
  SettingsHero,
  SettingsHeroDescription,
  SettingsHeroMedia,
  SettingsHeroTitle,
} from "@prismshadow/penguin-kit";
import { AppWindowIcon, BlocksIcon } from "kubai-icons-react/line";
import {
  SettingsCard,
  SettingsLinkRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { AgentIdentityCard } from "./agent-overview-fields";
import {
  localizedText,
  S,
  useRestoreApp,
  systemAppKey,
  useSystemApps,
  useLocale,
  useProject,
} from "@prismshadow/penguin-web/internal";
import { TileIcon, systemShortcutsOf } from "@prismshadow/penguin-web/internal-hub";
import { PartList, PartRow } from "./part-row";

/** The system Agent's own page: who it is, its parts, read-only, and where its folder is. */
export function SystemAgentOverview({
  data,
  agentId,
  picture,
  summary,
  partPath,
}: {
  data: AgentConfigResponse;
  agentId: string;
  picture: string | undefined;
  /** The list's row: the counts. */
  summary: AgentSummary | undefined;
  partPath: (tab: string) => string;
}) {
  const T = S.agent.home;
  const apps = useSystemApps().length;
  return (
    <div className="flex flex-col gap-6">
      <SettingsHero>
        <SettingsHeroMedia>
          <AgentAvatar id={agentId} src={picture} size="lg" />
        </SettingsHeroMedia>
        <SettingsHeroTitle>{S.agent.systemName}</SettingsHeroTitle>
        <SettingsHeroDescription>{S.agent.systemDescription}</SettingsHeroDescription>
      </SettingsHero>
      <SettingsCard title={T.can}>
        <SettingsLinkRow
          icon={BlocksIcon}
          label={S.agent.tabPlugins}
          description={summary && T.pluginsHint(summary.pluginCount, summary.skillCount, 0, 0)}
          to={partPath("plugins")}
          action={S.common.open}
        />
        <SettingsLinkRow
          icon={AppWindowIcon}
          label={S.agentPlugins.subPages.workbenches}
          description={S.agent.systemAppCount(apps)}
          to={partPath("workbenches")}
          action={S.common.open}
        />
      </SettingsCard>
      <AgentIdentityCard data={data} agentId={agentId} />
    </div>
  );
}

/**
 * The system Agent's Workbenches sub-page: the platform apps it serves, read-only, one row each
 * with Open, which uses the same running window as the app's App Center shortcut, and the icon
 * the App Center draws it with (owner 2026-12-24: one thing, one icon).
 */
export function SystemAgentApps() {
  const apps = useSystemApps();
  const projectId = useProject().currentProject?.projectId ?? null;
  const shortcuts = systemShortcutsOf(apps, projectId);
  const { locale } = useLocale();
  const navigate = useNavigate();
  const restore = useRestoreApp();
  return (
    <PartList label={S.agentPlugins.subPages.workbenches} empty={S.agent.systemAppsEmpty}>
      {apps.map((app, i) => {
        const title = localizedText(locale, app.title, app.titleZh);
        return (
          <PartRow
            key={app.key}
            leading={<TileIcon shortcut={shortcuts[i]!} size={36} />}
            title={title}
            trailing={
              <Button
                size="sm"
                variant="outline"
                aria-label={`${S.appCenter.menu.open} ${title}`}
                onClick={() => {
                  if (app.frame) restore(systemAppKey(app.key));
                  else void navigate(app.path);
                }}
              >
                {S.workbenches.openAction}
              </Button>
            }
          />
        );
      })}
    </PartList>
  );
}
