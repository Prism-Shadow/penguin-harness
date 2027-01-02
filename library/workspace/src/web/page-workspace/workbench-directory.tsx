import { useEffect, useState, type ReactNode } from "react";
import { AppGlyphIcon, EmptyState, ICON_SIZE, MenuItem, Spinner } from "@prismshadow/penguin-ui";
import { pageSessionId, getWorkbenches, sessionAppPair, usePageWorkspace, localizedText, S, launchApp, useRestoreApp, shortcutOfWorkbench, useLocale, useProject, useSafeMode, type RunningShortcut } from "@prismshadow/penguin-web/internal";
import { failureNode } from "@prismshadow/penguin-web-plugin";
import { appGlyphOf, appIdOf } from "@prismshadow/penguin-library-workbench/web/lib/app-marks";
import { locatedAppKey, appWindowPath } from "@prismshadow/penguin-library-workbench/web/lib/app-center-path";
import { runningWorkbenches, WORKBENCH_UPDATED_EVENT } from "@prismshadow/penguin-library-workbench/web/lib/workbench-tabs";

export function WorkbenchDirectory({ path }: { path: string }) {
  const { currentProject } = useProject();
  const params = new URL(path, "http://localhost").searchParams;
  const agentId = params.get("workbenches")!;
  const machineId = params.get("machine");
  const projectId = currentProject?.projectId;
  const [rows, setRows] = useState<RunningShortcut[] | null>(null);
  const [failure, setFailure] = useState<ReactNode>(null);
  const safe = useSafeMode();
  const restore = useRestoreApp();
  const workspace = usePageWorkspace();
  const { locale } = useLocale();
  useEffect(() => {
    if (!projectId || safe) return;
    let current = 0;
    let live = true;
    const load = async () => {
      const request = ++current;
      try {
        const list = await getWorkbenches(projectId, agentId, machineId);
        if (live && request === current) {
          setFailure(null);
          setRows(
            runningWorkbenches(list)
              .filter((w) => w.tabs.length)
              .map((w) =>
                shortcutOfWorkbench(projectId, { agentId, agentName: agentId }, w, machineId),
              ),
          );
        }
      } catch (err) {
        if (live && request === current)
          setFailure(failureNode(err, { what: "workbenches could not be read" }));
      }
    };
    void load();
    window.addEventListener(WORKBENCH_UPDATED_EVENT, load);
    return () => {
      live = false;
      window.removeEventListener(WORKBENCH_UPDATED_EVENT, load);
    };
  }, [agentId, machineId, projectId, safe]);
  return (
    <section
      aria-label={S.pageWorkspace.workbenches}
      className="h-full overflow-auto bg-canvas p-4"
    >
      <h2 className="mb-3 text-sm font-semibold">{S.pageWorkspace.workbenches}</h2>
      {failure ??
        (safe || rows?.length === 0 ? (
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
