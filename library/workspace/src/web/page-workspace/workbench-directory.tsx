import { useEffect, useState, type ReactNode } from "react";
import { AppGlyphIcon, EmptyState, ICON_SIZE, MenuItem, Spinner } from "@prismshadow/penguin-ui";
import {
  pageSessionId,
  appGlyphOf,
  appIdOf,
  getWorkbenches,
  locatedAppKey,
  appWindowPath,
  sessionAppPair,
  usePageWorkspace,
  localizedText,
  S,
  launchApp,
  useRestoreApp,
  shortcutOfWorkbench,
  runningWorkbenches,
  WORKBENCH_UPDATED_EVENT,
  failureNode,
  useLocale,
  useProject,
  useSafeMode,
} from "@prismshadow/penguin-web/internal";

export function useRunningApps(
  projectId: string | undefined,
  agentId: string | undefined,
  machineId: string | null,
) {
  const safe = useSafeMode();
  // Don't hand a file to the previous Agent while this one's list is loading.
  const scope = JSON.stringify([projectId, agentId, machineId, safe]);
  const [result, setResult] = useState<{
    scope: string;
    rows: ReturnType<typeof runningWorkbenches>;
    failure?: ReactNode;
  }>();
  useEffect(() => {
    if (!projectId || !agentId || safe) {
      setResult(undefined);
      return;
    }
    let current = 0;
    let live = true;
    const load = async () => {
      const request = ++current;
      try {
        const list = await getWorkbenches(projectId, agentId, machineId);
        if (live && request === current) {
          setResult({ scope, rows: runningWorkbenches(list) });
        }
      } catch (err) {
        if (live && request === current) {
          setResult({
            scope,
            rows: [],
            failure: failureNode(err, { what: "workbenches could not be read" }),
          });
        }
      }
    };
    void load();
    window.addEventListener(WORKBENCH_UPDATED_EVENT, load);
    return () => {
      live = false;
      window.removeEventListener(WORKBENCH_UPDATED_EVENT, load);
    };
  }, [agentId, machineId, projectId, safe, scope]);
  return result?.scope === scope ? result : { rows: safe ? [] : null, failure: null };
}

export function WorkbenchDirectory({ path }: { path: string }) {
  const { currentProject } = useProject();
  const params = new URL(path, "http://localhost").searchParams;
  const agentId = params.get("workbenches")!;
  const machineId = params.get("machine");
  const projectId = currentProject?.projectId;
  const { rows: running, failure } = useRunningApps(projectId, agentId, machineId);
  const rows = running?.filter((w) => w.tabs.some((tab) => !tab.readExtensions?.length)) ?? null;
  const restore = useRestoreApp();
  const workspace = usePageWorkspace();
  const { locale } = useLocale();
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
          rows.map((w) => {
            const shortcut = shortcutOfWorkbench(
              projectId!,
              { agentId, agentName: agentId },
              w,
              machineId,
            );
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
