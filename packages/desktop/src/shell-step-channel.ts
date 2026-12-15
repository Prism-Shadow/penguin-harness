/**
 * The shell-step bridge's wire: its IPC channels and what crosses them, shared by the main
 * process's end (shell-steps.ts) and the preload's (preload.ts). Imports nothing, so the sandboxed
 * preload can bundle it: it may require nothing but Electron's renderer modules.
 *
 * A shell step is a CLI command a shipped command declared runnable for the page
 * (`CliCommandData.shellStep`), which the shell runs on its own CLI — optionally with its own
 * server stopped around it, for a step no server may be running for. The page never names a file
 * to read: a file reaches the command only as a token the shell's own open dialog answered.
 */

export const SHELL_STEP_CHANNEL = {
  /** invoke(ShellStepFileRequest) → ShellStepFile | null: the open dialog. */
  chooseFile: "penguin-shell-step:choose-file",
  /** invoke(ShellStepFolderRequest) → string | null: the folder dialog. */
  chooseFolder: "penguin-shell-step:choose-folder",
  /** send(ShellStepRunRequest): run a step. */
  run: "penguin-shell-step:run",
  /** invoke → ShellStepState: where the step stands (a page loaded during or after one). */
  state: "penguin-shell-step:state",
  /** send: forget the chosen files and an ended step's state. */
  reset: "penguin-shell-step:reset",
  /** main → page: each change of the step's state. */
  update: "penguin-shell-step:update",
} as const;

export interface ShellStepFileRequest {
  /** The dialog's file types; "All files" is always added. */
  filters?: Array<{ name: string; extensions: string[] }>;
}

/** A file the open dialog answered: the token that names it to `run`, its name and its size. */
export interface ShellStepFile {
  token: string;
  name: string;
  bytes: number;
}

export interface ShellStepFolderRequest {
  /** Where the dialog opens; the home folder when absent or gone. */
  defaultPath?: string;
}

export interface ShellStepRunRequest {
  /** The command's words, space-joined (`backup restore`): one of the declared shell steps. */
  command: string;
  /** A token from `chooseFile`: its path is the command's first argument. */
  file?: string;
  /** The rest of the command line. The shell adds `--root <its data root>` last. */
  args?: string[];
  /** Written to the command's stdin, which is then closed (never an argument, never logged). */
  input?: string;
  /** Stop the shell's own server first, and start it and sign the window in again after. */
  stopServer?: boolean;
}

/** A refusal or a failure: the command's error code, or the shell's own. */
export interface ShellStepFailure {
  code: string;
  message: string;
}

/**
 * Where a step stands. `stopping` and `starting` are the shell's own server going down and coming
 * back; `running` carries the command's last event; `done` its result. An ended state lasts until
 * the page acknowledges it with `reset`, so a page that loads while the server comes back reads it.
 */
export type ShellStepState =
  | { phase: "idle" }
  | { phase: "stopping" }
  | { phase: "running"; event?: unknown }
  | { phase: "starting" }
  | { phase: "done"; result: unknown }
  | { phase: "failed"; error: ShellStepFailure };
