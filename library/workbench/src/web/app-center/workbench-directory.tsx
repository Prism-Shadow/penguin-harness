import { useAgentWorkbenches } from "../workbenches/use-agent-workbenches";
import { appGlyphOf, appIdOf } from "./app-marks";
import { locatedAppKey, appWindowPath } from "../lib/app-center-path";
import { launchApp, useRestoreApp } from "../lib/running-apps";
import { shortcutOfWorkbench } from "../lib/workbench-shortcut";
import { AppGlyphIcon, EmptyState, ICON_SIZE, MenuItem, Spinner } from "@prismshadow/penguin-ui";
import {
  pageSessionId,
  sessionAppPair,
  usePageWorkspace,
  localizedText,
  S,
  useLocale,
  useProject,
} from "@prismshadow/penguin-web/internal";

export function WorkbenchDirectory({ path }: { path: string }) {
  const { currentProject } = useProject();
  const params = new URL(path, "http://localhost").searchParams;
  const agentId = params.get("workbenches")!;
  const machineId = params.get("machine");
  const projectId = currentProject?.projectId;
  const restore = useRestoreApp();
  const workspace = usePageWorkspace();
  const { locale } = useLocale();
  const { rows: apps, failure } = useAgentWorkbenches(projectId, agentId, machineId);
  const rows =
    projectId && apps
      ? apps
          .filter((w) => w.tabs.length)
          .map((w) => shortcutOfWorkbench(projectId, { agentId, agentName: agentId }, w, machineId))
      : null;
  return (
    <section
      aria-label={S.pageWorkspace.workbenches}
      className="h-full overflow-auto bg-canvas p-4"
    >
      <h2 className="mb-3 text-sm font-semibold">{S.pageWorkspace.workbenches}</h2>
      {failure ??
        (rows?.length === 0 ? (
          <EmptyState title={S.pageWorkspace.empty} />
        ) : rows === null ? (
          <Spinner label={S.common.loading} />
        ) : (
          rows.map((shortcut) => {
            const key = locatedAppKey(shortcut.agentId, shortcut.workbenchId, shortcut.machineId);
            const title = localizedText(locale, shortcut.title, shortcut.titleZh);
            return (
              <MenuItem
                key={key}
                label={title}
                // A menu row of apps draws each app's glyph bare: only the App Center tiles it.
                glyph={
                  <AppGlyphIcon
                    appId={appIdOf(shortcut)}
                    glyph={appGlyphOf(shortcut)}
                    image={shortcut.icon}
                    size={ICON_SIZE.inlineGlyph}
                  />
                }
                onSelect={() => {
                  const pair = workspace && sessionAppPair(workspace.layout);
                  if (!workspace || !pair || !projectId) {
                    restore(key, shortcut);
                    return;
                  }
                  launchApp({ key, projectId, shortcut });
                  workspace.openBesideSession(pageSessionId(pair.session), {
                    id: "app:" + key,
                    kind: "window",
                    title,
                    path: appWindowPath(key),
                  });
                }}
              />
            );
          })
        ))}
    </section>
  );
}
