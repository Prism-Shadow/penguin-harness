/**
 * The App Center's apps in the search palette: the system apps and this server's workbench apps,
 * found by their name in either language. An empty field lists the viewer's recently used apps
 * (recent-apps.ts), then the rest in the App Center's order. Choosing one opens it as its tile
 * does: in its window over the App Center, or a system app drawn by a page of its own on that page.
 * A machine's apps are not asked for: the App Center reads them only once its remote folder opens;
 * nor another Project's.
 */
import { useMemo } from "react";
import { useNavigate } from "react-router";
import {
  S,
  localizedText,
  matchItems,
  registerPaletteSource,
  useAuth,
  useLocale,
  useProject,
  useRestoreApp,
  useSystemApps,
  inPlaceProject,
  type PaletteItem,
  type PalettePlace,
  type PaletteSource,
  type PaletteSourceResult,
} from "@prismshadow/penguin-web/internal";
import { appKeyOf, type LocatedShortcut } from "./arrangement";
import { TileIcon } from "./app-tile";
import { useRecentApps } from "./recent-apps";
import { systemShortcutsOf } from "./system-tiles";
import { useAppCenter } from "./use-app-center";

/** Whether the app opens in a window: every app but a system app drawn by a page of its own. */
const opensInWindow = (shortcut: LocatedShortcut) =>
  shortcut.system === undefined || shortcut.system.frame !== undefined;

function useApps(text: string, place: PalettePlace, ready: boolean): PaletteSourceResult {
  const { user } = useAuth();
  const { currentProject, agents } = useProject();
  const { locale } = useLocale();
  const projectId = currentProject?.projectId ?? null;
  const agentIds = agents.map((agent) => agent.agentId).join("\n");
  // Before the panel's first frame is up the App Center is not asked: the system apps say there
  // are apps to find.
  const { local, error } = useAppCenter(ready ? projectId : null, agentIds, false, false);
  const failed = error !== null;
  const systemApps = useSystemApps();
  const { recent, record } = useRecentApps(user?.userId ?? null, projectId);
  const restore = useRestoreApp();
  const navigate = useNavigate();
  // This server's apps of the current Project: a place that leaves either out has none of them.
  const inside =
    inPlaceProject(place, projectId) && (place.machine === "all" || place.machine === null);
  return useMemo(() => {
    if (!inside) return { items: [] };
    if (!ready) return { items: [], available: true };
    const shortcuts = [...systemShortcutsOf(systemApps, projectId), ...(local ?? [])].filter(
      (shortcut) => !shortcut.unavailable && shortcut.build !== "failed",
    );
    const rank = new Map(recent.map((key, i) => [key, i]));
    const ordered =
      text === ""
        ? shortcuts
            .map((shortcut, index) => ({ shortcut, index, key: appKeyOf(shortcut) }))
            .sort(
              (a, b) =>
                (rank.get(a.key) ?? Infinity) - (rank.get(b.key) ?? Infinity) || a.index - b.index,
            )
            .map((x) => x.shortcut)
        : shortcuts;
    const items = ordered.map((shortcut): PaletteItem => {
      const key = appKeyOf(shortcut);
      const other = locale === "zh" ? shortcut.title : shortcut.titleZh;
      return {
        id: `app:${key}`,
        title: localizedText(locale, shortcut.title, shortcut.titleZh),
        ...(shortcut.agentName ? { detail: shortcut.agentName } : {}),
        keywords: other !== undefined ? [other] : [],
        icon: <TileIcon shortcut={shortcut} size={18} />,
        ...(opensInWindow(shortcut) ? {} : { place: shortcut.path }),
        run: () => {
          record(key);
          if (opensInWindow(shortcut)) restore(key, shortcut);
          else void navigate(shortcut.path);
        },
      };
    });
    // The system apps are known at once; the Project's own are read when the panel opens.
    return {
      items: matchItems(items, text),
      pending: projectId !== null && local === null && !failed,
    };
  }, [
    ready,
    inside,
    systemApps,
    projectId,
    local,
    failed,
    recent,
    text,
    locale,
    record,
    restore,
    navigate,
  ]);
}

export const APPS_PALETTE_SOURCE: PaletteSource = {
  id: "apps",
  tab: "apps",
  order: 40,
  // An App Center read and its tiles; they join after the panel's first frame.
  defer: true,
  heading: () => S.commandPalette.headings.apps,
  use: (query) => useApps(query.text, query.place, query.ready),
};

/** Adds the apps to the palette; returns the way to take them out. */
export function registerAppsPaletteSource(): () => void {
  return registerPaletteSource(APPS_PALETTE_SOURCE);
}
