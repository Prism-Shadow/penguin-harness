import { useCallback, useState, type ReactNode } from "react";
import { AppWindow, WindowStack } from "@prismshadow/penguin-ui";
import { baseName, extOf } from "@prismshadow/penguin-web/internal";
import { workbenchTabsOf, type WorkbenchTab } from "./workbench-tabs";
import { useAgentWorkbenches } from "./use-agent-workbenches";
import { IsolatedFrame } from "./isolated-frame";

type Owner = { projectId: string; agentId: string };
type Page = { path: string; tab: WorkbenchTab; key: string };
const identity = (tab: WorkbenchTab) => JSON.stringify([tab.tabId, tab.revision, tab.uiRev]);

export function useFilePreview(
  owner: Owner | undefined,
  machine: string | null,
  scope: string,
  url: (path: string) => string,
) {
  const { rows, atSelection } = useAgentWorkbenches(owner?.projectId, owner?.agentId, machine);
  const [pages, setPages] = useState<Page[]>([]);
  const key = JSON.stringify([scope, owner?.projectId, owner?.agentId, machine]);
  const [bound, bind] = useState(key);
  const resolve = useCallback(
    (path: string, list = rows) => {
      if (!list || machine !== null) return;
      const extension = extOf(baseName(path));
      const hits = list.flatMap((w) =>
        w.error
          ? []
          : workbenchTabsOf([w], machine).filter((t) =>
              w.filePreviews?.some((p) => p.tab === t.key && p.extensions.includes(extension)),
            ),
      );
      return hits.length === 1 ? hits[0] : undefined;
    },
    [machine, rows],
  );
  const live =
    bound === key
      ? pages.filter((p) => {
          const now = resolve(p.path);
          return now && identity(now) === identity(p.tab);
        })
      : [];
  if (bound !== key) bind(key);
  if (live.length !== pages.length) setPages(live);
  // Return an opener, not a mounted page. The caller first checks that the selection still owns the request.
  const select = useCallback(
    async (path: string) => {
      const tab = resolve(path, await atSelection());
      if (!tab) return;
      return (reopen: boolean) => {
        const page = { path, tab, key: crypto.randomUUID() };
        setPages((open) => {
          if (!reopen && open.some((p) => p.path === path)) return open;
          return [...open.filter((p) => p.path !== path), page];
        });
        return identity(tab);
      };
    },
    [resolve, atSelection],
  );
  return {
    select,
    closeUnder: (path: string) =>
      setPages((open) => open.filter((p) => p.path !== path && !p.path.startsWith(path + "/"))),
    matches: (path: string, id: string) =>
      live.some((p) => p.path === path && identity(p.tab) === id),
    render: (active: string | undefined, native: ReactNode) =>
      owner ? (
        <WindowStack key={key} className="h-full min-w-0">
          <AppWindow shown={!active}>{native}</AppWindow>
          {live.map(({ path, tab, key }) => (
            <AppWindow key={key} shown={path === active}>
              <IsolatedFrame
                {...owner}
                tab={tab}
                selection={{
                  name: baseName(path),
                  path,
                  unavailable() {
                    setPages((open) => open.filter((page) => page.key !== key));
                  },
                  async read(signal) {
                    const valid = async () => {
                      const now = resolve(path, await atSelection());
                      signal.throwIfAborted();
                      if (!now || identity(now) !== identity(tab)) throw Error();
                    };
                    await valid();
                    const response = await fetch(url(path), { signal, redirect: "error" });
                    if (!response.ok) throw Error();
                    const file = await response.blob();
                    await valid();
                    return file;
                  },
                }}
              />
            </AppWindow>
          ))}
        </WindowStack>
      ) : (
        native
      ),
  };
}
