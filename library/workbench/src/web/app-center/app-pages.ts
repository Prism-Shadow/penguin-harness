import { matchPath, type Location } from "react-router";
import {
  type OpenPage,
  S,
  localizedText,
  useLocale,
  useSystemApps,
  systemAppFullPage,
} from "@prismshadow/penguin-web/internal";
import { APP_CENTER_PATH } from "../lib/app-center-path";
import { pathWithAt, windowAt, windowInFront } from "../lib/app-window-address";
import { closeApp, useRunningAppRecords } from "../lib/running-apps";
export function useAppPages(location: Location, contentPath: string) {
  const params = new URLSearchParams(location.search);
  const apps = useRunningAppRecords();
  const systems = useSystemApps();
  const { locale } = useLocale();
  const directoryAgent = params.get("workbenches");
  const win = windowInFront(location);
  const catalog = catalogPage();
  const app = apps.find((entry) => entry.key === win);
  const sys = systems.find((entry) =>
    matchPath({ path: entry.path, end: false }, location.pathname),
  );
  let current: OpenPage | null = null;
  if (win)
    current = {
      id: "app:" + win,
      kind: "window",
      path: contentPath,
      title: app
        ? localizedText(locale, app.shortcut.title, app.shortcut.titleZh)
        : win.split("/").at(-1)!,
    };
  else if (location.pathname === APP_CENTER_PATH && directoryAgent)
    current = {
      id: "workbenches:" + directoryAgent + ":" + (params.get("machine") ?? ""),
      kind: "page",
      title: S.pageWorkspace.workbenches,
      path: contentPath,
    };
  else if (location.pathname === APP_CENTER_PATH) current = { ...catalog, path: contentPath };
  else if (sys)
    current = {
      id: "app:system_agent/" + sys.key,
      kind: "system",
      path: contentPath,
      title: localizedText(locale, sys.title, sys.titleZh),
    };

  function fullPath(page: OpenPage) {
    const record = apps.find((entry) => "app:" + entry.key === page.id);
    if (!record) return;
    const { shortcut, projectId, selectedPath } = record;
    // Either kind of app opens its full page where its window's page is.
    const at = windowAt(new URL(page.path, window.location.origin));
    return shortcut.system?.frame !== undefined
      ? systemAppFullPage(projectId, shortcut.workbenchId, at)
      : pathWithAt(selectedPath ?? shortcut.path, at);
  }
  return {
    catalog,
    current,
    fullPath,
    closeWindow(page: OpenPage) {
      const record = apps.find((app) => "app:" + app.key === page.id);
      return record ? () => closeApp(record.key) : undefined;
    },
    inLayer: (page: OpenPage) =>
      page.kind === "window" &&
      (current?.id !== page.id || apps.some((app) => "app:" + app.key === page.id)),
  };
}

export function catalogPage(): OpenPage {
  return {
    id: "catalog",
    kind: "catalog",
    title: S.appCenter.title,
    path: APP_CENTER_PATH,
  };
}
