import { useContext, useEffect, useState, type ReactNode } from "react";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import {
  PageIdentity,
  pageSessionId,
  getWorkbenches,
  locatedAppKey,
  appWindowPath,
  panelHost,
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
  type RunningShortcut,
} from "@prismshadow/penguin-web/internal";
import { TileIcon } from "@prismshadow/penguin-library-workbench/web";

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
  const self = useContext(PageIdentity);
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
      data-wallpaper-surface="canvas"
      data-pane-scroller
      className="h-full overflow-auto bg-background p-4"
    >
      <h2 className="mb-3 text-sm font-semibold">{S.pageWorkspace.workbenches}</h2>
      {failure ??
        (safe || rows?.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{S.pageWorkspace.empty}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : rows === null ? (
          <div className="flex justify-center py-6 text-muted-foreground">
            <Spinner />
          </div>
        ) : (
          <ItemGroup>
            {rows.map((shortcut) => {
              const key = locatedAppKey(shortcut.agentId, shortcut.workbenchId, shortcut.machineId);
              const title = localizedText(locale, shortcut.title, shortcut.titleZh);
              return (
                // A link row, as the kit's linked Item: the app's window is where it goes.
                <Item
                  key={key}
                  size="sm"
                  render={<a href={appWindowPath(key)} />}
                  onClick={(event) => {
                    event.preventDefault();
                    const host = workspace && panelHost(workspace.layout);
                    if (!workspace || !host || !projectId) {
                      restore(key, shortcut);
                      return;
                    }
                    launchApp({ key, projectId, shortcut });
                    workspace.openBesideSession(
                      pageSessionId(host),
                      { id: "app:" + key, kind: "window", title, path: appWindowPath(key) },
                      undefined,
                      { from: self?.id },
                    );
                  }}
                >
                  <ItemMedia>
                    <TileIcon shortcut={shortcut} title={title} size={24} />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>{title}</ItemTitle>
                  </ItemContent>
                </Item>
              );
            })}
          </ItemGroup>
        ))}
    </section>
  );
}
