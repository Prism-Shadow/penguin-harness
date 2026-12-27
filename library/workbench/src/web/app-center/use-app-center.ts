/**
 * The App Center's data: the Project's shortcuts as the server lists them, each with its build
 * state, and the viewer's own arrangement of them.
 *
 * The list is read when the page opens and whenever the Project's Agent list changes, and again
 * when the server says a workbench of the Project starts loading (`workbench_building`, so a tile
 * turns to building on its own) or finished loading or went away (`workbench_updated` /
 * `workbench_removed`, so it turns live on its own). Those news can come in a burst — a restart
 * loads every workbench of an Agent — so they ask for one read a moment later rather than one
 * each. Only the newest read's answer is applied, and a read that fails keeps what is shown.
 *
 * An arrangement the viewer makes is shown at once and then written; a write that fails is said
 * in a toast and the list is read back, so the grid returns to what is stored.
 *
 * For an administrator the Project's machines list their apps too: each machine's own App Center
 * read through this server's proxy (lib/machine-catalogs.ts), labelled with the machine and keyed
 * `<machineId>:<agentId>/<workbenchId>`. The page asks for them only on demand (`remote`): the
 * App Center opens on this server's apps alone, and the machines are read when the viewer opens
 * the "Remote machine apps" folder (remote-apps-folder.tsx), once for the visit. Until then each machine
 * is listed with what the tab last held, and asked nothing. A machine out of reach keeps the tiles
 * it last answered (kept for the tab, without their icons), shown but not opened; a workbench's
 * news from a machine reads that machine again, once the machines are being read.
 *
 * The arrangement is this server's, one for every machine. The grid never shows a machine's app,
 * so a machine's key the stored arrangement holds (placed before the folder existed) is kept as it
 * is until its machine leaves the Project's list (`awaitedApp`): moving the tiles on screen never
 * drops it (arrangement.ts, `keepUnseenApps`).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type {
  AppCenterLayout,
  AppCenterShortcut,
  AppCenterUnavailable,
} from "@prismshadow/penguin-library-workbench";
import {
  api,
  openDomainEvents,
  SYSTEM_AGENT_ID,
  createCatalogStore,
  createReadStore,
  useMachineCatalogs,
  useMachines,
  toastApiError,
  workbenchAppPath,
  WORKBENCH_BUILDING_EVENT,
  WORKBENCH_NEWS_SETTLE_MS,
  WORKBENCH_UPDATED_EVENT,
  type WorkbenchUpdatedDetail,
  failureNode,
} from "@prismshadow/penguin-web/internal";

import { appAwaited, isRemoteAppKey, type LocatedShortcut } from "./arrangement";

/** Each machine's shortcuts, kept for the tab: display data only, no icon and no path. */
const remoteApps = createCatalogStore<AppCenterShortcut[]>(
  "apps.v1",
  (shortcuts) =>
    shortcuts.map(
      ({ agentId, agentName, workbenchId, packageName, plugin, title, titleZh, tab, build }) => ({
        agentId,
        agentName,
        workbenchId,
        ...(packageName ? { packageName } : {}),
        ...(plugin ? { plugin } : {}),
        title,
        titleZh,
        tab,
        build,
        path: "",
      }),
    ),
  Array.isArray,
);

const loadRemoteApps = (projectId: string, machineId: string) =>
  api.getAppCenter(projectId, machineId).then((r) => r.shortcuts);

const loadRemoteHidden = (projectId: string, machineId: string) =>
  api.getAppCenter(projectId, machineId, true).then((r) => r.shortcuts);

/** One machine's apps, as the "Remote machine apps" folder shows them. */
export interface MachineApps {
  machineId: string;
  /** The machine's alias: its section's heading. */
  label: string;
  /**
   * `loading`: asked, and nothing known yet; `ready`: answered, or showing what the tab last held
   * while it is asked again; `offline`: not connected; `failed`: connected, and its read failed.
   */
  state: "loading" | "ready" | "offline" | "failed";
  /** Its shortcuts, live or as last held; empty while nothing is known. */
  apps: LocatedShortcut[];
  /** Asks the machine again. */
  retry: () => void;
}

export interface AppCenterData {
  /**
   * This server's shortcuts in its order, then each machine's; null until this server first
   * answers for this Project (or, when it fails, until a machine does).
   */
  shortcuts: LocatedShortcut[] | null;
  /** This server's shortcuts alone; null until it first answers for this Project. */
  local: LocatedShortcut[] | null;
  /** Every machine of the Project the viewer reads (administrators only), in name order. */
  machines: MachineApps[];
  /** The names of the machines whose tiles are not live: out of reach, or their read failed. */
  unavailableMachines: string[];
  /** Reads again every connected machine whose read failed; null when none did. */
  retryFailures: (() => void) | null;
  /** Whether a stored app is one the grid cannot show yet (arrangement.ts, `appAwaited`). */
  awaitedApp: (key: string) => boolean;
  /** Reads one machine's apps again, or this server's without a machine. */
  refreshMachine: (machineId?: string) => void;
  /** The viewer's arrangement; null for the server's order. */
  layout: AppCenterLayout | null;
  /** Why the newest read failed, with 「[报告问题]」 for a failure; null once one succeeds. */
  error: ReactNode;
  reload: () => void;
  /** Shows and stores an arrangement; null restores the server's order. */
  saveLayout: (layout: AppCenterLayout | null) => void;
}

export function useAppCenter(
  projectId: string | null,
  agentIds: string,
  hidden = false,
  /** False: no machine is asked anything yet (the App Center before its remote folder opens). */
  remote = true,
): AppCenterData {
  /** The newest answer, with the Project it is about: another Project's tiles are never shown. */
  const [loaded, setLoaded] = useState<{
    projectId: string;
    shortcuts: AppCenterShortcut[];
    unavailable?: AppCenterUnavailable;
    layout: AppCenterLayout | null;
  } | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  /** Reads and writes so far: a read's answer applies only while nothing newer was asked. */
  const asked = useRef(0);
  const writes = useRef(Promise.resolve());

  const load = useCallback(async () => {
    if (projectId === null) return;
    const ask = ++asked.current;
    try {
      await writes.current;
      if (ask !== asked.current) return;
      const { shortcuts, layout, unavailable } = await api.getAppCenter(projectId, null, hidden);
      if (ask !== asked.current) return;
      setLoaded({ projectId, shortcuts, layout, unavailable });
      setError(null);
    } catch (err) {
      if (ask === asked.current) {
        setError(failureNode(err, { what: "the App Center could not be read" }));
      }
    }
  }, [projectId, hidden]);

  // An Agent added or removed adds or removes its tiles.
  useEffect(() => {
    void load();
  }, [load, agentIds]);

  // The restore dialog reads hidden apps afresh. Its results never enter the tile cache.
  const [hiddenApps] = useState(() => (hidden ? createReadStore<AppCenterShortcut[]>() : null));
  const remotes = useMachineCatalogs(
    hiddenApps ?? remoteApps,
    projectId,
    hidden ? loadRemoteHidden : loadRemoteApps,
    remote,
  );
  const { state: machineList, settled: machinesSettled } = useMachines();
  const catalogs = useRef(remotes);
  catalogs.current = remotes;
  useEffect(() => {
    const machines = new Set<string | null>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const news = (event: Event) => {
      const detail = (event as CustomEvent<WorkbenchUpdatedDetail>).detail;
      if (detail.projectId !== projectId) return;
      machines.add(detail.machineId ?? null);
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        for (const id of machines) {
          if (id === null) void load();
          else catalogs.current.find((r) => r.machine.machineId === id)?.refresh();
        }
        machines.clear();
      }, WORKBENCH_NEWS_SETTLE_MS);
    };
    window.addEventListener(WORKBENCH_UPDATED_EVENT, news);
    window.addEventListener(WORKBENCH_BUILDING_EVENT, news);
    return () => {
      if (timer !== null) clearTimeout(timer);
      window.removeEventListener(WORKBENCH_UPDATED_EVENT, news);
      window.removeEventListener(WORKBENCH_BUILDING_EVENT, news);
    };
  }, [load, projectId]);

  const liveRemoteIds = remote
    ? remotes
        .filter((r) => r.live)
        .map((r) => r.machine.machineId)
        .sort()
        .join("\0")
    : "";
  useEffect(() => {
    if (!remote || projectId === null || liveRemoteIds === "") return;
    const machineIds = liveRemoteIds.split("\0");
    const conns = machineIds.map((machineId) => {
      let openedOnce = false;
      return openDomainEvents(
        `/api/projects/${encodeURIComponent(projectId)}/app-center/events`,
        {
          onEvent: (raw) => {
            const ev = raw as {
              type?: string;
              projectId?: string;
              agentId?: string;
              workbenchId?: string;
            };
            if (ev.type === "workbench_updated" || ev.type === "workbench_removed") {
              window.dispatchEvent(
                new CustomEvent(WORKBENCH_UPDATED_EVENT, {
                  detail: { projectId: ev.projectId, agentId: ev.agentId, machineId },
                }),
              );
            } else if (ev.type === "workbench_building") {
              window.dispatchEvent(
                new CustomEvent(WORKBENCH_BUILDING_EVENT, {
                  detail: {
                    projectId: ev.projectId,
                    agentId: ev.agentId,
                    workbenchId: ev.workbenchId,
                    machineId,
                  },
                }),
              );
            }
          },
          onOpen: () => {
            if (openedOnce) {
              window.dispatchEvent(
                new CustomEvent(WORKBENCH_UPDATED_EVENT, {
                  detail: { projectId, machineId },
                }),
              );
            }
            openedOnce = true;
          },
        },
        machineId,
      );
    });
    return () => {
      for (const conn of conns) conn.close();
    };
  }, [remote, projectId, liveRemoteIds]);

  const current = loaded !== null && loaded.projectId === projectId ? loaded : null;

  const located = remotes.flatMap(({ machine, live, value }) =>
    (value ?? []).map((shortcut) => ({
      ...shortcut,
      machineId: machine.machineId,
      machineLabel: machine.label,
      unavailable: !live,
      path: workbenchAppPath(
        projectId!,
        shortcut.agentId,
        shortcut.workbenchId,
        shortcut.tab,
        machine.machineId,
      ),
    })),
  );
  const saveLayout = useCallback(
    (layout: AppCenterLayout | null) => {
      if (!current || projectId === null) return;
      // A read already under way answers with the arrangement from before this one.
      const revision = ++asked.current;
      setLoaded((prev) =>
        prev !== null && prev.projectId === projectId ? { ...prev, layout } : prev,
      );
      writes.current = writes.current.then(async () => {
        try {
          await api.putAppCenterLayout(projectId, layout);
        } catch (err) {
          toastApiError(err);
          if (revision === asked.current) void load();
        }
      });
    },
    [projectId, load, current],
  );

  return {
    shortcuts: current
      ? [...current.shortcuts, ...located]
      : error && located.length
        ? located
        : null,
    local: current?.shortcuts ?? null,
    machines: remotes.map(({ machine, live, value, error: failed, refresh }) => {
      const apps = located.filter((app) => app.machineId === machine.machineId);
      const state =
        machine.link !== "connected"
          ? "offline"
          : failed !== null
            ? "failed"
            : live || value !== null
              ? "ready"
              : "loading";
      return { machineId: machine.machineId, label: machine.label, state, apps, retry: refresh };
    }),
    retryFailures: remotes.some((r) => r.error && r.machine.link === "connected")
      ? () =>
          remotes
            .filter((r) => r.error && r.machine.link === "connected")
            .forEach((r) => r.refresh())
      : null,
    unavailableMachines: remotes
      .filter((r) => r.machine.link !== "connected" || r.error)
      .map((r) => r.machine.label),
    awaitedApp: (key) => {
      // The grid never shows a machine's app: its stored place stays while its machine is listed.
      if (isRemoteAppKey(key))
        return appAwaited(
          key,
          machinesSettled && machineList !== null
            ? remotes.map((r) => ({ machineId: r.machine.machineId, answered: false }))
            : null,
        );
      if (key.startsWith(SYSTEM_AGENT_ID + "/")) return appAwaited(key, null);
      const unavailable = current?.unavailable;
      // A server predating availability details cannot confirm why an app went missing.
      if (current && !unavailable) return true;
      return (
        unavailable !== undefined &&
        (unavailable.agents.includes(key.split("/")[0]!) || unavailable.apps.includes(key))
      );
    },
    refreshMachine: (machineId) =>
      machineId ? remotes.find((r) => r.machine.machineId === machineId)?.refresh() : void load(),
    layout: current?.layout ?? null,
    error,
    reload: () => void load(),
    saveLayout,
  };
}
