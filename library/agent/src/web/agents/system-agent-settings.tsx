import { AgentOverviewField, AgentStateSection } from "./agent-overview-fields";
import { useNavigate } from "react-router";
import type { AgentConfigResponse } from "@prismshadow/penguin-library-agent/types";
import { Button } from "@prismshadow/penguin-kit";
import {
  AlarmClockIcon,
  AppWindowIcon,
  BotIcon,
  BrainIcon,
  Building2Icon,
  ChartColumnIcon,
  CpuIcon,
  EyeIcon,
  FolderIcon,
  LayoutGridIcon,
  PuzzleIcon,
  SendIcon,
  ServerIcon,
  SquareTerminalIcon,
  UsersIcon,
} from "lucide-react";
import {
  localizedText,
  S,
  useRestoreApp,
  systemAppKey,
  useSystemApps,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import type { IconComponent } from "./kit-parts";
import { PartList, PartRow } from "./part-row";

/** A platform page's icon (its name in the UI package's registry), drawn from lucide. */
const APP_ICONS: Record<string, IconComponent> = {
  alarmClock: AlarmClockIcon,
  barChart: ChartColumnIcon,
  brain: BrainIcon,
  building: Building2Icon,
  chip: CpuIcon,
  eye: EyeIcon,
  folder: FolderIcon,
  paperPlane: SendIcon,
  puzzle: PuzzleIcon,
  robot: BotIcon,
  robotPair: UsersIcon,
  server: ServerIcon,
  terminalWindow: SquareTerminalIcon,
  tiles: LayoutGridIcon,
};

/** A platform app's icon: its page's, else the window. */
function appIcon(icon: string | undefined): IconComponent {
  return (icon !== undefined && Object.hasOwn(APP_ICONS, icon) && APP_ICONS[icon]) || AppWindowIcon;
}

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
 * with Open, which uses the same running window as the app's App Center shortcut.
 */
export function SystemAgentApps() {
  const apps = useSystemApps();
  const { locale } = useLocale();
  const navigate = useNavigate();
  const restore = useRestoreApp();
  return (
    <PartList label={S.agentPlugins.subPages.workbenches} empty={S.agent.systemAppsEmpty}>
      {apps.map((app) => {
        const title = localizedText(locale, app.title, app.titleZh);
        const Icon = appIcon(app.icon);
        return (
          <PartRow
            key={app.key}
            leading={<Icon aria-hidden />}
            leadingVariant="icon"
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
