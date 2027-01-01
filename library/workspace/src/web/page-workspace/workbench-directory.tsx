import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { WorkbenchFrame } from "@prismshadow/penguin-library-workbench/web/workbenches/workbench-frame";
import {
  Modal,
  AppGlyphIcon,
  EmptyState,
  ICON_SIZE,
  MenuItem,
  Spinner,
} from "@prismshadow/penguin-ui";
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
  useResolvedLocale,
  workbenchTabsOf,
} from "@prismshadow/penguin-web/internal";

function useRunningApps(projectId: string | undefined, agentId: string, machineId: string | null) {
  const [rows, setRows] = useState<ReturnType<typeof runningWorkbenches> | null>(null);
  const [failure, setFailure] = useState<ReactNode>(null);
  const safe = useSafeMode();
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
          setRows(runningWorkbenches(list).filter((w) => w.tabs.length));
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
  return { rows: safe ? [] : rows, failure };
}

export function FileApps({
  projectId,
  agentId,
  machineId,
  file,
  onQuote,
}: {
  projectId: string;
  agentId: string;
  machineId: string | null;
  onQuote?: ComponentProps<typeof WorkbenchFrame>["onQuote"];
  file: { path: string; name: string; fileUrl: string };
}) {
  const { rows } = useRunningApps(projectId, agentId, machineId);
  const ext = file.name.split(".").pop()!.toLowerCase();
  return rows?.map((w) => {
    if (w.error) return null;
    const match = w.tabs.find((t) => t.readExtensions?.includes(ext));
    if (!match) return null;
    const tab = workbenchTabsOf([w], machineId).find((t) => t.key === match.key);
    if (!tab) return null;
    return (
      <FileApp
        key={JSON.stringify([tab.tabId, tab.revision])}
        projectId={projectId}
        agentId={agentId}
        tab={tab}
        file={file}
        onQuote={onQuote}
      />
    );
  });
}

function FileApp({ onQuote, ...props }: ComponentProps<typeof WorkbenchFrame>) {
  const [open, setOpen] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const title = localizedText(useResolvedLocale(), props.tab.title, props.tab.titleZh);
  return (
    <div>
      <button
        type="button"
        className="truncate text-xs hover:underline"
        onClick={() => setOpen(true)}
      >
        {title}
      </button>
      {open && (
        <Modal open title={title} widthClass="sm:max-w-5xl" onClose={() => setOpen(false)}>
          <div ref={body} className="h-[70vh]">
            <WorkbenchFrame
              {...props}
              onFillApp={() => void body.current?.requestFullscreen?.().catch(() => {})}
              onQuote={
                onQuote &&
                ((text, anchor) => {
                  setOpen(false);
                  onQuote(text, anchor);
                })
              }
            />
          </div>
        </Modal>
      )}
    </div>
  );
}

export function WorkbenchDirectory({ path }: { path: string }) {
  const { currentProject } = useProject();
  const params = new URL(path, "http://localhost").searchParams;
  const agentId = params.get("workbenches")!;
  const machineId = params.get("machine");
  const projectId = currentProject?.projectId;
  const { rows, failure } = useRunningApps(projectId, agentId, machineId);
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
