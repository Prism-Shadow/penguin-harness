import { AgentOverviewField, AgentStateSection } from "./agent-overview-fields";
import { useNavigate } from "react-router";
import type { AgentConfigResponse } from "@prismshadow/penguin-library-agent/types";
import { Button } from "@prismshadow/penguin-kit";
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

/** The overview: who the system Agent is, and where its State lives. */
export function SystemAgentOverview({ data }: { data: AgentConfigResponse }) {
  return (
    <div className="flex flex-col gap-4">
      <AgentOverviewField label={S.common.name}>{S.agent.systemName}</AgentOverviewField>
      <AgentOverviewField label={S.agent.description}>
        {S.agent.systemDescription}
      </AgentOverviewField>
      <AgentStateSection data={data} />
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
