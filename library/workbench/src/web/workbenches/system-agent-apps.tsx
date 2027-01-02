import {
  appArtOfEntry,
  appIdOf,
} from "@prismshadow/penguin-library-workbench/web/app-center/app-marks";
import { useRestoreApp } from "@prismshadow/penguin-library-workbench/web/lib/running-apps";
import { useNavigate } from "react-router";
import { AppTileIcon, Button, ListRow, Pill, SettingsList } from "@prismshadow/penguin-ui";
import {
  localizedText,
  S,
  systemAppKey,
  useSystemApps,
  useLocale,
} from "@prismshadow/penguin-web/internal";
/** Edge of a row's mark, in px: the tile every settings row leads with. */
const MARK_PX = 36;

/** Platform apps use the same running window as their App Center shortcut. */
export function SystemAgentApps() {
  const apps = useSystemApps();
  const { locale } = useLocale();
  const navigate = useNavigate();
  const restore = useRestoreApp();
  return (
    <div className="space-y-4">
      <SettingsList label={S.agentPlugins.subPages.workbenches} empty={S.agent.systemAppsEmpty}>
        {apps.map((app) => {
          const title = localizedText(locale, app.title, app.titleZh);
          const entry = { workbenchId: app.key, system: true };
          return (
            <ListRow
              key={app.key}
              as="li"
              leading={
                <AppTileIcon appId={appIdOf(entry)} art={appArtOfEntry(entry)} size={MARK_PX} />
              }
              title={title}
              titleTrail={<Pill>{S.agent.systemAppTag}</Pill>}
              trailing={
                <Button
                  size="sm"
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
      </SettingsList>
    </div>
  );
}
