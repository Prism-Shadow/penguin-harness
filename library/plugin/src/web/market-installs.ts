/**
 * The market owns a guide for each open or background install. Its lifetime is one visit to a
 * Project, independent of the tab, search and layout. A server request can finish before the
 * guide has finished installing on the Agent. A batch owns its own progress and cancellation.
 */
import { useMemo, useSyncExternalStore } from "react";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import type { InstalledPluginsResponse } from "@prismshadow/penguin-library-machine/contract";
import type { DownloadProgress } from "./install-progress";
import type { RunLogLine } from "./install-run";
import type { PluginRow } from "./plugin-groups";
import type { InstallFailure } from "./plugin-install-flow";
import { installedPlugins, installedPluginsKey } from "./plugin-reads";

/** A response includes the entire Project table. After another writer's reply, only a fresh
 * read can tell which snapshot is newer, especially if one machine took longer to answer. */
export function deploymentWriter(projectId: string) {
  const key = installedPluginsKey(projectId, null);
  const before = installedPlugins.get(key);
  return (next: InstalledPluginsResponse) => {
    if (installedPlugins.get(key) === before) installedPlugins.accept(key, next);
    else installedPlugins.invalidate(key);
  };
}

interface Guide {
  row: PluginRow;
  machineId: string | undefined;
  open: boolean;
  running: boolean;
}

interface Request {
  kind: "single" | "batch" | "remove";
  id: string;
  progress: DownloadProgress | null;
  stage: InstallStage | null;
  log: readonly RunLogLine[];
  cancellable: boolean | null;
}

interface Task {
  guide?: Guide | undefined;
  request?: Request | undefined;
  failure?: InstallFailure | undefined;
}

/** Claim a package synchronously, even if a second click reaches the page before React paints. */
function marketInstalls() {
  let tasks: ReadonlyMap<string, Task> = new Map();
  const listeners = new Set<() => void>();
  const change = (key: string, patch: Partial<Task>) => {
    const entry = { ...tasks.get(key), ...patch };
    const next = new Map(tasks);
    if (entry.guide || entry.request || entry.failure) next.set(key, entry);
    else next.delete(key);
    tasks = next;
    for (const listener of listeners) listener();
  };
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => tasks,
    open(key: string, row: PluginRow, machineId: string | undefined) {
      const previous = tasks.get(key);
      if (previous?.request && previous.request.kind !== "single") return;
      change(key, {
        guide: { row, machineId, open: true, running: previous?.guide?.running ?? false },
      });
    },
    guideChanged(key: string, patch: Partial<Pick<Guide, "open" | "running">>) {
      const current = tasks.get(key)?.guide;
      if (!current) return;
      const guide = { ...current, ...patch };
      if (guide.open === current.open && guide.running === current.running) return;
      change(key, { guide: guide.open || guide.running ? guide : undefined });
    },
    dismiss: (key: string) => change(key, { failure: undefined }),
    start(key: string, kind: Request["kind"], id: string) {
      const current = tasks.get(key);
      if (current?.request || (kind !== "single" && current?.guide)) return null;
      let request: Request = { kind, id, progress: null, stage: null, log: [], cancellable: null };
      change(key, { request, failure: undefined });
      const update = (patch: Partial<Request>) => {
        if (tasks.get(key)?.request !== request) return;
        request = { ...request, ...patch };
        change(key, { request });
      };
      return {
        onProgress: (received: number, total: number | null) =>
          update({ progress: { received, total } }),
        onStage: (stage: InstallStage) => update({ stage, progress: null }),
        onLog: (text: string) => update({ log: [...request.log, { at: Date.now(), text }] }),
        onRun: ({ cancellable }: { cancellable: boolean }) => update({ cancellable }),
        report: () => request,
        finish(failure?: InstallFailure) {
          if (tasks.get(key)?.request === request) change(key, { request: undefined, failure });
        },
      };
    },
  };
}

export function useMarketInstalls(visit: object) {
  // A late callback still owns its old store, which the new visit never subscribes to.
  const store = useMemo(marketInstalls, [visit]);
  const tasks = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  return { store, tasks };
}
