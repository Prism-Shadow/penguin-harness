/**
 * The main process's end of the shell-step bridge (shell-step-channel.ts, preload.ts): running a
 * CLI command for the page, which only a process outside the server can run — such as one that
 * needs the server stopped while it works on the data root.
 *
 * Which commands may run is never the page's to say. The shell runs its own CLI with
 * `PENGUIN_SHELL_STEP=1`, under which the CLI registers only the paths shipped commands declared
 * (`CliCommandData.shellStep`) and answers in JSON lines; and before it stops anything, the shell
 * asks that CLI which steps are declared and refuses any other command itself.
 *
 * - `chooseFile` / `chooseFolder`: the system's dialogs. A chosen file is answered as a token, and
 *   the path behind a token is the only file a step is ever given: no path to read comes from the
 *   page.
 * - `run`: `penguin <command words> [<file>] <args> --root <the shell's data root>` on the app's
 *   own runtime, with what the page sent piped into stdin. With `stopServer` the shell stops its
 *   own server first — refused when the root's server is not the shell's — holding off every
 *   relink, restart and update swap meanwhile, and afterwards starts it, signs the window in and,
 *   when the step succeeded, loads the app afresh: what the server serves may have changed.
 * - `state` and `update`: where the step stands, asked or pushed — the command's events while it
 *   runs, then its result or its error.
 * - `reset`: forget the chosen files and an ended step.
 *
 * Only the main window's own page is heard. Pure: Electron, the CLI's process, the files and the
 * server's lifecycle are handed in (main.ts), so it runs under plain vitest with fakes.
 */
import { randomUUID } from "node:crypto";
import path from "node:path";
import { SHELL_STEP_CHANNEL } from "./shell-step-channel.js";
import type {
  ShellStepFailure,
  ShellStepFile,
  ShellStepFileRequest,
  ShellStepFolderRequest,
  ShellStepRunRequest,
  ShellStepState,
} from "./shell-step-channel.js";
import type { TrayLocale } from "./tray-menu.js";

export { SHELL_STEP_CHANNEL };

/** An IPC message's event, as far as the bridge reads it. */
export interface ShellStepIpcEvent {
  sender: unknown;
}

/** The part of `ipcMain` the bridge registers on. */
export interface ShellStepIpc {
  on(channel: string, listener: (event: ShellStepIpcEvent, ...args: unknown[]) => void): unknown;
  handle(
    channel: string,
    listener: (event: ShellStepIpcEvent, ...args: unknown[]) => unknown,
  ): unknown;
}

/** The part of the main window used here. */
export interface ShellStepWindow {
  readonly webContents: { send(channel: string, ...args: unknown[]): void };
  isDestroyed(): boolean;
  loadURL(url: string): Promise<unknown>;
}

/** The options of Electron's open dialog this sets. */
export interface ShellStepDialogOptions {
  title: string;
  buttonLabel: string;
  defaultPath?: string;
  properties: Array<"openFile" | "openDirectory" | "createDirectory">;
  filters?: Array<{ name: string; extensions: string[] }>;
}

/** The system's dialogs: Electron's `dialog.showOpenDialog`, over the main window. */
export interface ShellStepDialogs {
  showOpenDialog(
    options: ShellStepDialogOptions,
  ): Promise<{ canceled: boolean; filePaths: string[] }>;
}

/** One run of the shell's own CLI. */
export interface ShellStepCliRun {
  argv: string[];
  /** Added to the shell's environment. */
  env: Record<string, string>;
  /** Written to stdin, which is then closed (closed at once without it). */
  input?: string;
  /** Each line the CLI writes on stdout. */
  onLine: (line: string) => void;
}

/** The shell's own CLI, run as a child process on the app's runtime. */
export interface ShellStepCli {
  run(run: ShellStepCliRun): Promise<{ code: number | null; stderr: string }>;
}

/** The files the bridge reads. */
export interface ShellStepFiles {
  size(file: string): Promise<number>;
  exists(file: string): boolean;
  home(): string;
}

/** The app's server, as main.ts runs it. */
export interface ShellStepServerControl {
  /** The pid of the server this app started, while it runs; null when the root's server is another's. */
  ownServerPid(): number | null;
  /**
   * Holds off everything that would bring a server back on its own — relinking, restarting the
   * server after it exits, an update's swap — while `on`.
   */
  holdServer(on: boolean): void;
  /** Closes the link and stops the app's own server; resolves once it is gone. */
  stopOwnServer(): Promise<void>;
  /** Chooses a server again (starting the app's own) and signs the window in; its origin. */
  startServer(): Promise<string | null>;
}

export interface ShellStepsDeps {
  ipc: ShellStepIpc;
  currentWindow: () => ShellStepWindow | null;
  dialogs: ShellStepDialogs;
  cli: ShellStepCli;
  files: ShellStepFiles;
  server: ShellStepServerControl;
  /** The data root this app owns; null until boot resolves it. */
  root: () => string | null;
  locale: () => TrayLocale;
  log: (line: string) => void;
  newToken?: () => string;
}

/** What a shell step may be handed: generous, but bounded. */
const ARGS_MAX = 256;
const ARG_MAX = 4096;
const INPUT_MAX = 64 * 1024;

/** A command is its words: lowercase, as command keys are, separated by one space. */
const COMMAND_SHAPE = /^[a-z][a-z0-9-]*( [a-z][a-z0-9-]*)*$/;

const LABELS: Record<
  TrayLocale,
  { chooseFile: string; chooseFolder: string; allFiles: string; choose: string }
> = {
  zh: { chooseFile: "选择文件", chooseFolder: "选择文件夹", allFiles: "所有文件", choose: "选择" },
  en: {
    chooseFile: "Choose a file",
    chooseFolder: "Choose a folder",
    allFiles: "All files",
    choose: "Choose",
  },
};

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function failureOf(value: unknown): ShellStepFailure | null {
  if (!isObject(value) || typeof value.code !== "string") return null;
  return { code: value.code, message: typeof value.message === "string" ? value.message : "" };
}

/** The run request's fields, each kept only when well-formed; null when it cannot run at all. */
function runRequest(value: unknown): ShellStepRunRequest | null {
  if (!isObject(value) || typeof value.command !== "string") return null;
  const req: ShellStepRunRequest = { command: value.command };
  if (value.file !== undefined) {
    if (typeof value.file !== "string") return null;
    req.file = value.file;
  }
  if (value.args !== undefined) {
    if (
      !Array.isArray(value.args) ||
      value.args.length > ARGS_MAX ||
      !value.args.every((a) => typeof a === "string" && a.length <= ARG_MAX)
    ) {
      return null;
    }
    req.args = value.args as string[];
  }
  if (value.input !== undefined) {
    if (typeof value.input !== "string" || value.input.length > INPUT_MAX) return null;
    req.input = value.input;
  }
  if (value.stopServer === true) req.stopServer = true;
  return req;
}

function fileRequest(value: unknown): ShellStepFileRequest {
  if (!isObject(value) || !Array.isArray(value.filters)) return {};
  const filters = value.filters
    .filter(isObject)
    .filter((f) => typeof f.name === "string" && Array.isArray(f.extensions))
    .map((f) => ({
      name: (f.name as string).slice(0, 100),
      extensions: (f.extensions as unknown[]).filter(
        (e): e is string => typeof e === "string" && /^[A-Za-z0-9]{1,16}$/.test(e),
      ),
    }))
    .filter((f) => f.extensions.length > 0)
    .slice(0, 10);
  return { filters };
}

function folderRequest(value: unknown): ShellStepFolderRequest {
  if (!isObject(value)) return {};
  const defaultPath = value.defaultPath;
  return typeof defaultPath === "string" && defaultPath !== "" ? { defaultPath } : {};
}

/** One line the CLI wrote, as the step's answer: an event, the result or the error. */
type StepLine = { event: unknown } | { result: unknown } | { error: ShellStepFailure };

function stepLineOf(line: string): StepLine | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(value)) return null;
  if ("error" in value) {
    const error = failureOf(value.error);
    return error === null ? null : { error };
  }
  if ("result" in value) return { result: value.result };
  if ("event" in value) return { event: value.event };
  return null;
}

const SHELL_STEP_ENV = { PENGUIN_SHELL_STEP: "1" } as const;

/** Registers the bridge's handlers, once for the app's life. */
export function installShellSteps(deps: ShellStepsDeps): void {
  const log = (line: string): void => deps.log(`[shell] shell step: ${line}`);
  const newToken = deps.newToken ?? randomUUID;
  /** The files the open dialog answered, by token: the only paths a step is given. */
  const files = new Map<string, string>();
  /** The steps the CLI declares, asked once it answers. */
  let declared: readonly string[] | null = null;
  let running = false;
  let state: ShellStepState = { phase: "idle" };

  const ownWindow = (event: ShellStepIpcEvent): ShellStepWindow | null => {
    const target = deps.currentWindow();
    if (target === null || target.isDestroyed()) return null;
    if (event.sender !== target.webContents) {
      deps.log("[shell] refused a shell-step message from a page other than the main window's");
      return null;
    }
    return target;
  };

  const setState = (next: ShellStepState): void => {
    state = next;
    const target = deps.currentWindow();
    if (target !== null && !target.isDestroyed()) {
      target.webContents.send(SHELL_STEP_CHANNEL.update, state);
    }
  };

  const refuse = (code: string, message: string): void => {
    log(`refused: ${code}`);
    setState({ phase: "failed", error: { code, message } });
  };

  /** The steps the CLI declares; asked of the CLI the first time. */
  const declaredSteps = async (): Promise<readonly string[]> => {
    if (declared !== null) return declared;
    const answered: { steps?: readonly string[] } = {};
    await deps.cli.run({
      argv: [],
      env: { ...SHELL_STEP_ENV },
      onLine: (line) => {
        const answer = stepLineOf(line);
        if (answer !== null && "result" in answer && isObject(answer.result)) {
          const list = answer.result.steps;
          if (Array.isArray(list)) {
            answered.steps = list.filter((s): s is string => typeof s === "string");
          }
        }
      },
    });
    if (answered.steps !== undefined) declared = answered.steps;
    return answered.steps ?? [];
  };

  const chooseFile = async (req: ShellStepFileRequest): Promise<ShellStepFile | null> => {
    const labels = LABELS[deps.locale()];
    const answer = await deps.dialogs.showOpenDialog({
      title: labels.chooseFile,
      buttonLabel: labels.choose,
      defaultPath: deps.files.home(),
      properties: ["openFile"],
      filters: [...(req.filters ?? []), { name: labels.allFiles, extensions: ["*"] }],
    });
    const file = answer.filePaths[0];
    if (answer.canceled || file === undefined) return null;
    const token = newToken();
    files.set(token, file);
    log(`chose ${file}`);
    return { token, name: path.basename(file), bytes: await deps.files.size(file) };
  };

  const chooseFolder = async (req: ShellStepFolderRequest): Promise<string | null> => {
    const labels = LABELS[deps.locale()];
    const defaultPath =
      req.defaultPath !== undefined && deps.files.exists(req.defaultPath)
        ? req.defaultPath
        : deps.files.home();
    const answer = await deps.dialogs.showOpenDialog({
      title: labels.chooseFolder,
      buttonLabel: labels.choose,
      defaultPath,
      properties: ["openDirectory", "createDirectory"],
    });
    const folder = answer.filePaths[0];
    return answer.canceled || folder === undefined ? null : folder;
  };

  /** Runs the step's command line; its result, or why it failed. */
  const runCli = async (
    argv: string[],
    req: ShellStepRunRequest,
    serverPid: number | null,
  ): Promise<{ result: unknown } | { error: ShellStepFailure }> => {
    const got: { result?: { value: unknown }; error?: ShellStepFailure } = {};
    const ended = await deps.cli.run({
      argv,
      env: {
        ...SHELL_STEP_ENV,
        ...(serverPid !== null ? { PENGUIN_SHELL_SERVER_PID: String(serverPid) } : {}),
      },
      ...(req.input !== undefined ? { input: req.input } : {}),
      onLine: (line) => {
        const answer = stepLineOf(line);
        if (answer === null) return;
        if ("error" in answer) got.error = answer.error;
        else if ("result" in answer) got.result = { value: answer.result };
        else setState({ phase: "running", event: answer.event });
      },
    });
    if (got.error !== undefined) return { error: got.error };
    if (ended.code === 0 && got.result !== undefined) return { result: got.result.value };
    const said = ended.stderr.trim().split("\n").at(-1) ?? "";
    return {
      error: {
        code: "failed",
        message: said !== "" ? said : `The command ended with exit code ${String(ended.code)}.`,
      },
    };
  };

  const run = async (req: ShellStepRunRequest): Promise<void> => {
    if (running) {
      // The step under way keeps its state: a second run must not report it as failed.
      log("refused: a step is already under way");
      return;
    }
    const root = deps.root();
    if (root === null) {
      refuse("failed", "The app has no data root yet.");
      return;
    }
    if (!COMMAND_SHAPE.test(req.command)) {
      refuse("not_a_shell_step", "That is not a command line the app runs for a page.");
      return;
    }
    const file = req.file === undefined ? undefined : files.get(req.file);
    if (req.file !== undefined && file === undefined) {
      refuse("unknown_file", "Choose the file again: the app does not know that one.");
      return;
    }
    running = true;
    try {
      if (!(await declaredSteps()).includes(req.command)) {
        refuse("not_a_shell_step", `'${req.command}' is not a command the app runs for a page.`);
        return;
      }
      const argv = [
        ...req.command.split(" "),
        ...(file !== undefined ? [file] : []),
        ...(req.args ?? []),
        // Last, so the shell's root stands whatever the page's arguments say.
        "--root",
        root,
      ];
      if (req.stopServer === true) await runWithServerStopped(argv, req, root);
      else await runBeside(argv, req);
    } finally {
      running = false;
    }
  };

  /** A step beside the running server: the server is told to the CLI, so a check passes over it. */
  const runBeside = async (argv: string[], req: ShellStepRunRequest): Promise<void> => {
    log(`running ${req.command}`);
    setState({ phase: "running" });
    const ended = await runCli(argv, req, deps.server.ownServerPid());
    log(`${req.command}: ${"error" in ended ? ended.error.code : "done"}`);
    setState(
      "error" in ended
        ? { phase: "failed", error: ended.error }
        : { phase: "done", result: ended.result },
    );
  };

  /** A step with the shell's own server stopped around it. */
  const runWithServerStopped = async (
    argv: string[],
    req: ShellStepRunRequest,
    root: string,
  ): Promise<void> => {
    if (deps.server.ownServerPid() === null) {
      refuse(
        "server_not_own",
        `A PenguinHarness server this app did not start is running on ${root}. Stop that ` +
          `server first, then try again. Nothing was changed.`,
      );
      return;
    }
    log(`running ${req.command} with the server stopped`);
    setState({ phase: "stopping" });
    deps.server.holdServer(true);
    let ended: { result: unknown } | { error: ShellStepFailure };
    try {
      await deps.server.stopOwnServer();
      setState({ phase: "running" });
      ended = await runCli(argv, req, null);
    } catch (err) {
      ended = { error: { code: "failed", message: messageOf(err) } };
    }
    log(`${req.command}: ${"error" in ended ? ended.error.code : "done"}`);
    setState({ phase: "starting" });
    deps.server.holdServer(false);
    let origin: string | null = null;
    try {
      origin = await deps.server.startServer();
    } catch (err) {
      log(`the server did not start again: ${messageOf(err)}`);
      if (!("error" in ended)) ended = { error: { code: "failed", message: messageOf(err) } };
    }
    if ("error" in ended) {
      setState({ phase: "failed", error: ended.error });
      return;
    }
    // What the server serves may have changed under the page: it boots afresh.
    const target = deps.currentWindow();
    if (origin !== null && target !== null && !target.isDestroyed()) {
      target.loadURL(`${origin}/`).catch((err: unknown) => {
        log(`the window did not load the app again: ${messageOf(err)}`);
      });
    }
    setState({ phase: "done", result: ended.result });
  };

  const reset = (): void => {
    if (running) {
      log("ignored a reset while a step is under way");
      return;
    }
    files.clear();
    if (state.phase === "done" || state.phase === "failed") setState({ phase: "idle" });
  };

  deps.ipc.handle(SHELL_STEP_CHANNEL.chooseFile, (event, req) =>
    ownWindow(event) === null || running ? null : chooseFile(fileRequest(req)),
  );
  deps.ipc.handle(SHELL_STEP_CHANNEL.chooseFolder, (event, req) =>
    ownWindow(event) === null ? null : chooseFolder(folderRequest(req)),
  );
  deps.ipc.handle(SHELL_STEP_CHANNEL.state, (event) =>
    ownWindow(event) === null ? { phase: "idle" } : state,
  );
  deps.ipc.on(SHELL_STEP_CHANNEL.run, (event, req) => {
    if (ownWindow(event) === null) return;
    const parsed = runRequest(req);
    if (parsed === null) refuse("bad_request", "The step's request is not well-formed.");
    else void run(parsed);
  });
  deps.ipc.on(SHELL_STEP_CHANNEL.reset, (event) => {
    if (ownWindow(event) !== null) reset();
  });
}
