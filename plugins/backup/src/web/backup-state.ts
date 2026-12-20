/**
 * Settings › Server › Backup & move's restore, from the file a person picked to the row's result
 * line. Backing up has no state: it is a download link.
 *
 * - `open` reads the file through (../restore-driver.ts, `scanBackup`) and asks the server for the
 *   plan; a file that is not a backup, is damaged, is too new or lacks the part is refused in
 *   place, before anything is sent.
 * - `confirm` replays the file, keeping what is already here unless Replace was chosen, with the
 *   progress on screen; `stop` sends nothing further.
 * - The dialog closes on the row's result line, which stays until the page closes.
 *
 * A vanilla store with its async actions, so its behaviour runs in Node against the fetch fake.
 */
import { createStore } from "zustand/vanilla";
import { apiErrorText } from "@prismshadow/penguin-web-plugin";
import { BackupFormatError } from "../format/format";
import type { BackupFormatProblem } from "../format/format";
import {
  planRestore,
  runRestore,
  scanBackup,
  type RestoreProgress,
  type RestoreResult,
  type ScannedBackup,
} from "../restore-driver";
import type { BackupScope, RestorePlan } from "../types";
import * as api from "./api";

/** A file being restored, from the check to the replay. */
export interface RestoreRun {
  scope: BackupScope;
  fileName: string;
  phase: "checking" | "refused" | "plan" | "running";
  /** Why the file is refused: a problem of the file, or the server's words. */
  problem?: BackupFormatProblem;
  error?: string;
  scanned?: ScannedBackup;
  plan?: RestorePlan;
  /** This server's version, when it could be read. */
  serverVersion?: string;
  replace: boolean;
  progress?: RestoreProgress;
}

/** A finished restore, with the display names its lines need. */
export interface RestoreOutcomeLine {
  result: RestoreResult;
  projectName: (id: string) => string;
  agentName: (projectId: string, agentId: string) => string;
}

export interface BackupPageState {
  run: RestoreRun | null;
  results: Partial<Record<BackupScope, RestoreOutcomeLine>>;
}

export interface BackupPageActions {
  open: (scope: BackupScope, file: Blob & { name: string }) => Promise<void>;
  setReplace: (replace: boolean) => void;
  confirm: () => Promise<void>;
  stop: () => void;
  close: () => void;
}

export type BackupPageStore = ReturnType<typeof createBackupPageStore>;

const restoreCalls = {
  plan: api.planRestore,
  createProject: api.createProject,
  restoreProject: api.restoreProject,
  installPlugin: api.installPlugin,
  restoreAgent: api.restoreAgent,
  restoreTraces: api.restoreTraces,
};

function namesOf(scanned: ScannedBackup): Omit<RestoreOutcomeLine, "result"> {
  const projects = new Map((scanned.request.projects ?? []).map((p) => [p.id, p.name]));
  const agents = new Map(
    (scanned.request.agents ?? []).map((a) => [`${a.projectId}/${a.agentId}`, a.name]),
  );
  return {
    projectName: (id) => projects.get(id) ?? id,
    agentName: (projectId, agentId) => agents.get(`${projectId}/${agentId}`) ?? agentId,
  };
}

export function createBackupPageStore() {
  let file: Blob | null = null;
  let stopping: AbortController | null = null;
  return createStore<BackupPageState & BackupPageActions>((set, get) => {
    const current = (run: RestoreRun) => get().run === run;
    const patch = (run: RestoreRun, next: Partial<RestoreRun>): RestoreRun => {
      const updated = { ...run, ...next };
      if (current(run)) set({ run: updated });
      return updated;
    };
    return {
      run: null,
      results: {},

      open: async (scope, picked) => {
        file = picked;
        let run: RestoreRun = { scope, fileName: picked.name, phase: "checking", replace: false };
        set({ run });
        try {
          const scanned = await scanBackup(() => picked.stream(), scope);
          if (!current(run)) return;
          const [plan, serverVersion] = await Promise.all([
            planRestore(restoreCalls, scanned),
            api.getServerVersion().catch(() => undefined),
          ]);
          run = patch(run, {
            phase: "plan",
            scanned,
            plan,
            ...(serverVersion !== undefined ? { serverVersion } : {}),
          });
        } catch (err) {
          if (err instanceof BackupFormatError)
            patch(run, { phase: "refused", problem: err.problem });
          else patch(run, { phase: "refused", error: apiErrorText(err) });
        }
      },

      setReplace: (replace) => {
        const run = get().run;
        if (run?.phase === "plan") set({ run: { ...run, replace } });
      },

      confirm: async () => {
        let run = get().run;
        if (run?.phase !== "plan" || file === null || !run.scanned || !run.plan) return;
        const { scanned, plan, replace, scope } = run;
        const picked = file;
        stopping = new AbortController();
        run = patch(run, { phase: "running" });
        let result: RestoreResult;
        try {
          result = await runRestore({
            api: restoreCalls,
            open: () => picked.stream(),
            scanned,
            plan,
            replace,
            signal: stopping.signal,
            onProgress: (progress) => {
              const now = get().run;
              if (now !== null && now.phase === "running") set({ run: { ...now, progress } });
            },
            errorText: (err) => apiErrorText(err),
          });
        } catch (err) {
          // The file changed or could not be read again: nothing further was sent.
          result = {
            added: { projects: 0, plugins: 0, agents: 0, sessions: 0 },
            replaced: { projects: 0, agents: 0 },
            skipped: [],
            sessionsPresent: 0,
            todo: [],
            failures: [{ part: scanned.parts[0]!, name: run.fileName, message: apiErrorText(err) }],
            stopped: true,
          };
        }
        stopping = null;
        file = null;
        set({ run: null, results: { ...get().results, [scope]: { result, ...namesOf(scanned) } } });
      },

      stop: () => stopping?.abort(),

      close: () => {
        if (get().run?.phase === "running") {
          stopping?.abort();
          return;
        }
        file = null;
        set({ run: null });
      },
    };
  });
}
