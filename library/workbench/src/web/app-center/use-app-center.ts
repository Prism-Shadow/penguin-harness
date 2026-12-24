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
 * in a toast and the list is read back, so the grid returns to what is stored. An app the viewer
 * hides leaves the same way, and comes back to its place when that is undone.
 *
 * The newest answer is kept for the tab, per Project and account, and shown at once the next time
 * a page asks, while the server is asked again; the shell asks once ahead of the first visit
 * (`useWarmAppCenter`). An app that a new answer leaves as it was stays the same object, so its
 * tile does not draw again.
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
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type {
  AppCenterLayout,
  AppCenterShortcut,
  AppCenterUnavailable,
} from "@prismshadow/penguin-library-workbench";
import {
  api,
  SYSTEM_AGENT_ID,
  createCatalogStore,
  createReadStore,
  readKey,
  useAuth,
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

import { appAwaited, appKeyOf, isRemoteAppKey, type LocatedShortcut } from "./arrangement";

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

/** What the server answered about a Project, with the viewer's arrangement as it stands now. */
interface Answer {
  projectId: string;
  shortcuts: AppCenterShortcut[];
  unavailable?: AppCenterUnavailable | undefined;
  layout: AppCenterLayout | null;
}

const answers = createReadStore<Answer>();
const answerKey = (projectId: string, userId: string) => readKey(projectId, null, userId);

/** `next` with each shortcut that reads as it did in `last` as the same object. */
function withSame(next: AppCenterShortcut[], last: AppCenterShortcut[] = []): AppCenterShortcut[] {
  const known = new Map(last.map((shortcut) => [appKeyOf(shortcut), shortcut] as const));
  return next.map((shortcut) => {
    const was = known.get(appKeyOf(shortcut));
    return was !== undefined && JSON.stringify(was) === JSON.stringify(shortcut) ? was : shortcut;
  });
}

async function askServer(projectId: string, hidden: boolean, opening = false): Promise<Answer> {
  const { shortcuts, layout, unavailable } = await api.getAppCenter(
    projectId,
    null,
    hidden,
    opening,
  );
  return { projectId, shortcuts, layout, unavailable };
}

/** Reads the current Project's App Center once, when idle, so its first visit has the cards at once. */
export function useWarmAppCenter(projectId: string | null): void {
  const userId = useAuth().user?.userId ?? null;
  useEffect(() => {
    if (projectId === null || userId === null) return;
    const key = answerKey(projectId, userId);
    if (typeof requestIdleCallback !== "function" || answers.get(key).value !== null) return;
    const idle = requestIdleCallback(() => {
      // The page says what fails when it reads for itself.
      void answers.read(key, () => askServer(projectId, false)).catch(() => undefined);
    });
    return () => cancelIdleCallback(idle);
  }, [projectId, userId]);
}

/** `make()`'s last answer until one of `inputs` changes, however many there are. */
function useKept<T>(inputs: readonly unknown[], make: () => T): T {
  const kept = useRef<{ inputs: readonly unknown[]; value: T } | null>(null);
  const last = kept.current;
  if (
    last === null ||
    last.inputs.length !== inputs.length ||
    inputs.some((input, i) => !Object.is(input, last.inputs[i]))
  )
    kept.current = { inputs, value: make() };
  return kept.current!.value;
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
  /**
   * Hides an app, this server's at once and a machine's when it has answered. `stored` rejects when
   * that is refused, with the app back in its place; `undo` shows it there again.
   */
  hide: (shortcut: LocatedShortcut) => { stored: Promise<void>; undo: () => Promise<void> };
}

export function useAppCenter(
  projectId: string | null,
  agentIds: string,
  hidden = false,
  /** False: no machine is asked anything yet (the App Center before its remote folder opens). */
  remote = true,
  /** The page itself, where an app is likely to be opened next: the server gets ready for it. */
  opening = false,
): AppCenterData {
  const userId = useAuth().user?.userId ?? null;
  /** Where the answer is kept; the restore dialog's, with the hidden apps, is not. */
  const key = hidden || projectId === null || userId === null ? null : answerKey(projectId, userId);
  /** The newest answer, with the Project it is about: another Project's tiles are never shown. */
  const [loaded, setLoaded] = useState<Answer | null>(null);
  const current =
    loaded !== null && loaded.projectId === projectId
      ? loaded
      : key === null
        ? null
        : answers.get(key).value;
  const shown = useRef(current);
  shown.current = current;
  /** Shows an answer and keeps it for the next visit. */
  const take = useCallback(
    (next: Answer) => {
      const last = shown.current;
      const answer = { ...next, shortcuts: withSame(next.shortcuts, last?.shortcuts) };
      if (last !== null && JSON.stringify(last) === JSON.stringify(answer)) return setLoaded(last);
      shown.current = answer;
      if (key !== null) answers.accept(key, answer);
      setLoaded(answer);
    },
    [key],
  );
  const [error, setError] = useState<ReactNode>(null);
  /** Reads and writes so far: a read's answer applies only while nothing newer was asked. */
  const asked = useRef(0);
  /**
   * The writes still without an answer: a read waits for them. A write itself waits for nothing
   * (the server takes them in the order they come), so a page left right after an Undo has sent it.
   */
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  const sent = useCallback(<T>(write: Promise<T>): Promise<T> => {
    writes.current = Promise.allSettled([writes.current, write]);
    return write;
  }, []);

  const load = useCallback(async () => {
    if (projectId === null) return;
    const ask = ++asked.current;
    try {
      await writes.current;
      if (ask !== asked.current) return;
      const answer = await askServer(projectId, hidden, opening);
      if (ask !== asked.current) return;
      take(answer);
      setError(null);
    } catch (err) {
      if (ask === asked.current) {
        setError(failureNode(err, { what: "the App Center could not be read" }));
      }
    }
  }, [projectId, hidden, opening, take]);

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

  // The machines and their apps stay the same objects until an answer or a link changes, so a
  // render for anything else draws no tile again.
  const machines = useKept(
    [
      projectId,
      ...remotes.flatMap(({ machine, live, value, error: failed }) => [
        machine.machineId,
        machine.label,
        machine.link,
        live,
        value,
        failed,
      ]),
    ],
    () =>
      remotes.map(({ machine, live, value, error: failed }): MachineApps => {
        const { machineId, label } = machine;
        const state =
          machine.link !== "connected"
            ? "offline"
            : failed !== null
              ? "failed"
              : live || value !== null
                ? "ready"
                : "loading";
        const apps = (value ?? []).map((shortcut) => ({
          ...shortcut,
          machineId,
          machineLabel: label,
          unavailable: !live,
          path: workbenchAppPath(
            projectId!,
            shortcut.agentId,
            shortcut.workbenchId,
            shortcut.tab,
            machineId,
          ),
        }));
        const retry = () =>
          catalogs.current.find((r) => r.machine.machineId === machineId)?.refresh();
        return { machineId, label, state, apps, retry };
      }),
  );
  const saveLayout = useCallback(
    (layout: AppCenterLayout | null) => {
      if (shown.current === null || projectId === null) return;
      // A read already under way answers with the arrangement from before this one.
      const revision = ++asked.current;
      take({ ...shown.current, layout });
      sent(api.putAppCenterLayout(projectId, layout)).catch((err: unknown) => {
        toastApiError(err);
        if (revision === asked.current) void load();
      });
    },
    [projectId, load, take, sent],
  );
  const machineIds = useMemo(
    () => (machinesSettled && machineList !== null ? machines.map((m) => m.machineId) : null),
    [machinesSettled, machineList, machines],
  );
  const awaitedApp = useCallback(
    (key: string) => {
      // The grid never shows a machine's app: its stored place stays while its machine is listed.
      if (isRemoteAppKey(key))
        return appAwaited(
          key,
          machineIds?.map((machineId) => ({ machineId, answered: false })) ?? null,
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
    [machineIds, current],
  );
  const refreshMachine = useCallback(
    (machineId?: string) =>
      machineId
        ? catalogs.current.find((r) => r.machine.machineId === machineId)?.refresh()
        : void load(),
    [load],
  );

  const hide = useCallback(
    (shortcut: LocatedShortcut) => {
      const { agentId, workbenchId, machineId } = shortcut;
      const isIt = (other: AppCenterShortcut) =>
        other.agentId === agentId && other.workbenchId === workbenchId;
      const place = shown.current?.shortcuts.findIndex(isIt) ?? -1;
      const put = (on: boolean) => {
        if (machineId !== undefined || shown.current === null) return;
        const shortcuts = shown.current.shortcuts.filter((other) => !isIt(other));
        if (on) shortcuts.splice(place, 0, shortcut);
        // As for an arrangement: a read already under way answers with the list from before.
        asked.current++;
        take({ ...shown.current, shortcuts });
      };
      const show = async (on: boolean) => {
        if (projectId === null) return;
        put(on);
        try {
          await sent(
            api.setWorkbenchAppCenter(projectId, agentId, workbenchId, on, machineId ?? null),
          );
        } catch (err) {
          // At once, not with the next read: a move made before it would store the page's
          // arrangement, in which the app's group is gone.
          if (!on) put(true);
          throw err;
        } finally {
          refreshMachine(machineId);
        }
      };
      return { stored: show(false), undo: () => show(true) };
    },
    [projectId, take, sent, refreshMachine],
  );

  const located = machines.flatMap((machine) => machine.apps);
  const failures = remotes.filter((r) => r.error && r.machine.link === "connected");
  return {
    shortcuts: current
      ? [...current.shortcuts, ...located]
      : error && located.length
        ? located
        : null,
    local: current?.shortcuts ?? null,
    machines,
    retryFailures: failures.length > 0 ? () => failures.forEach((r) => r.refresh()) : null,
    unavailableMachines: remotes
      .filter((r) => r.machine.link !== "connected" || r.error)
      .map((r) => r.machine.label),
    awaitedApp,
    refreshMachine,
    layout: current?.layout ?? null,
    error,
    reload: () => void load(),
    saveLayout,
    hide,
  };
}
