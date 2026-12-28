import { AppGlyphIcon, EmptyState, ICON_SIZE, MenuItem, Spinner } from "@prismshadow/penguin-ui";
import {
  pageSessionId,
  appGlyphOf,
  appIdOf,
  locatedAppKey,
  appWindowPath,
  sessionAppPair,
  usePageWorkspace,
  localizedText,
  S,
  launchApp,
  useRestoreApp,
  shortcutOfWorkbench,
  workbenchTabsOf,
  useLocale,
  useProject,
} from "@prismshadow/penguin-web/internal";
import { useAgentWorkbenches } from "../use-agent-workbenches";

export function WorkbenchDirectory({ path }: { path: string }) {
  const { currentProject } = useProject();
  const params = new URL(path, "http://localhost").searchParams;
  const agentId = params.get("workbenches")!;
  const machineId = params.get("machine");
  const projectId = currentProject?.projectId;
  const { rows: running, failure } = useAgentWorkbenches(projectId, agentId, machineId);
  const rows = running?.filter((w) => workbenchTabsOf([w]).length) ?? null;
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
