/** One server install or removal at a time, as the market's rows show it while it runs. */
import { useState } from "react";
import { toast } from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  failureOf,
  notifyPluginsChanged,
  toastApiError,
  toastFailure,
  toldFailure,
} from "@prismshadow/penguin-web/internal";
import type { InstalledPluginsResponse } from "@prismshadow/penguin-library-machine/contract";
import type { RunLogLine } from "./install-run";
import type { DownloadProgress } from "./install-progress";
import type { useMachineMarkets } from "./machine-markets";
import type { InstallFailure } from "./plugin-install-flow";
import { installedPlugins, installedPluginsKey } from "./plugin-reads";
import type { ServerCancel, ServerOutcome } from "./use-install-run";

export interface ServerChange {
  specifier: string;
  install: boolean;
  version?: string | undefined;
  projectId: string;
  machineId: string;
}

/** The last install's reports. They stay for its row to read once it is over (`id` null). */
interface ServerRun {
  id: string | null;
  specifier: string;
  projectId: string;
  /** Whether the server can still stop it; null until it says, and on a server that never does. */
  cancellable: boolean | null;
  stage: api.InstallStage | null;
  progress: DownloadProgress | null;
  log: readonly RunLogLine[];
}

export function useServerInstall({
  selfId,
  isCurrentVisit,
  allowed,
  machineMarkets,
  onLanded,
  onSettled,
}: {
  selfId: string | undefined;
  /** Whether the visit of this pass is still the one on screen. */
  isCurrentVisit: () => boolean;
  /** Whether a change still belongs to what the page shows. */
  allowed: (change: ServerChange) => boolean;
  machineMarkets: ReturnType<typeof useMachineMarkets>;
  /** This server has a new package. */
  onLanded: () => void;
  onSettled: () => void;
}) {
  const [held, hold] = useState<string | null>(null);
  const [run, setRun] = useState<ServerRun | null>(null);
  const [failures, setFailures] = useState<ReadonlyMap<string, InstallFailure>>(new Map());
  const setFailure = (specifier: string, why: InstallFailure | null) =>
    setFailures((m) => {
      const next = new Map(m);
      if (why === null) next.delete(specifier);
      else next.set(specifier, why);
      return next;
    });

  /**
   * A machine is handed its part in the background: its row keeps its state until the machine has
   * answered again. One that cannot answer keeps its last answer.
   */
  const rereadMachine = async ({ install, projectId, machineId }: ServerChange) => {
    const market = machineMarkets.find((m) => m.machineId === machineId);
    if (market !== undefined) {
      await market.rereadRunning();
      if (install) market.refresh();
      return;
    }
    const key = installedPluginsKey(projectId, machineId);
    installedPlugins.invalidate(key);
    await installedPlugins
      .read(key, () => api.getInstalledPlugins(projectId, machineId))
      .catch(() => undefined);
  };

  /**
   * Fetches the package and lists it for the Project, or takes it off the list. `quiet` is the
   * install guide's, whose steps say how it went.
   */
  const apply = async (change: ServerChange, quiet = false): Promise<ServerOutcome> => {
    const { specifier, install, projectId, machineId } = change;
    if (held !== null || !allowed(change)) {
      if (held === null) onSettled();
      return {
        ok: false,
        failure: {
          failure: { text: S.plugins.run.blocked, report: null },
          stage: null,
          progress: null,
        },
      };
    }
    hold(specifier);
    const id = api.newInstallRun();
    // Kept outside the state too, for a failure to say where the install stopped.
    const reached: Pick<ServerRun, "stage" | "progress"> = { stage: null, progress: null };
    const report = (next: (now: ServerRun) => Partial<ServerRun>) => {
      if (isCurrentVisit()) setRun((r) => (r?.id === id ? { ...r, ...next(r) } : r));
    };
    if (install) {
      setFailure(specifier, null);
      setRun({ id, specifier, projectId, cancellable: null, stage: null, progress: null, log: [] });
    }
    try {
      const next = install
        ? await api.installPluginStream(
            projectId,
            change.version ? `${specifier}@${change.version}` : specifier,
            machineId,
            (received, total) => {
              reached.progress = { received, total };
              report(() => ({ progress: reached.progress }));
            },
            (stage) => {
              // A download belongs to one source: the next step's words replace its percent.
              Object.assign(reached, { stage, progress: null });
              report(() => ({ ...reached }));
            },
            (text) => report((r) => ({ log: [...r.log, { at: Date.now(), text }] })),
            { run: id, onRun: ({ cancellable }) => report(() => ({ cancellable })) },
          )
        : await api.uninstallPlugin(projectId, specifier, machineId);
      notifyPluginsChanged(projectId);
      // A later visit has read the list itself.
      if (isCurrentVisit() && machineId !== selfId) await rereadMachine(change);
      if (!isCurrentVisit()) return { ok: true, response: next };
      installedPlugins.accept(installedPluginsKey(projectId, null), next);
      if (install && machineId === selfId) onLanded();
      if (!quiet) toastApplied(next, change);
      return { ok: true, response: next };
    } catch (e) {
      const failure: InstallFailure = {
        failure: failureOf(e, { what: "a plugin could not be installed on the server" }),
        ...reached,
      };
      // Cancelled and rolled back: nothing failed, and the run that asked says what was undone.
      if (install && api.isInstallCancelled(e)) return { ok: false, failure, cancelled: true };
      if (isCurrentVisit()) {
        if (install) setFailure(specifier, failure);
        else toastApiError(e);
      }
      return { ok: false, failure };
    } finally {
      setRun((r) =>
        r?.id === id ? { ...r, id: null, cancellable: null, stage: null, progress: null } : r,
      );
      if (isCurrentVisit()) {
        hold(null);
        onSettled();
      }
    }
  };

  const cancel = async (specifier: string): Promise<ServerCancel> => {
    if (run === null || run.id === null || run.specifier !== specifier) return "missing";
    try {
      await api.cancelPluginInstall(run.projectId, run.id);
      return "cancelling";
    } catch (e) {
      const code = e instanceof api.ApiError ? e.code : null;
      if (code === "install_committing") return "committing";
      return code === "install_not_found" ? "missing" : "failed";
    }
  };

  return {
    /** The specifier being changed: the list is written one verb at a time. */
    held,
    hold,
    apply,
    cancel,
    failures,
    setFailure,
    runOf: (specifier: string | undefined) =>
      specifier !== undefined && run?.specifier === specifier ? run : null,
  };
}

function toastApplied(next: InstalledPluginsResponse, { specifier, install }: ServerChange): void {
  const words = S.plugins.installModel;
  const error = next.plugins.find((p) => p.specifier === specifier)?.error;
  if (!install) toast.success(S.common.saved);
  else if (next.loading === true) toast.success(words.loadingToast(specifier));
  else if (next.installed?.from === "offline") toast.success(words.offlineToast(specifier));
  else if (error !== undefined)
    toastFailure(
      toldFailure(S.plugins.deploymentFailedToast(specifier, error), {
        what: "a plugin failed to load after it was installed",
        facts: [["Plugin", specifier]],
        detail: error,
      }),
    );
  else toast.success(S.plugins.deploymentInstalledToast(specifier));
}
