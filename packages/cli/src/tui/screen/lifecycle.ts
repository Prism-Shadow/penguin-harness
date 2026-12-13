/**
 * Process, OS signal, and stdin EOF/close cleanup guard for the terminal screen.
 *
 * Ensures terminal modes (cursor visibility, bracketed paste, keyboard protocol, raw mode)
 * are promptly restored on `SIGINT`, `SIGTERM`, `SIGHUP` (where supported), `stdin` `end`/`close`,
 * `uncaughtExceptionMonitor`, and direct `process.exit()` — without emitting abort/approval
 * intents, swallowing normal Node signal/exception semantics, or leaking duplicate listeners
 * across suspend/resume cycles.
 */

export type TerminationSignal = "SIGINT" | "SIGTERM" | "SIGHUP";

export type LifecycleRestoreReason = "signal" | "eof" | "fatal" | "exit";

export interface LifecycleRestoreContext {
  readonly signal?: TerminationSignal;
  /** True when the process is about to terminate immediately after restore. */
  readonly willTerminate: boolean;
}

export interface LifecycleTargetProcess {
  readonly pid: number;
  readonly platform: NodeJS.Platform;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  off(event: string, listener: (...args: unknown[]) => void): unknown;
  listenerCount(event: string): number;
  kill(pid: number, signal?: NodeJS.Signals | number): boolean;
  exit(code?: number): never;
}

export interface LifecycleTargetStdin {
  readonly isTTY?: boolean;
  setRawMode?(mode: boolean): unknown;
  pause?(): unknown;
  on(event: "end" | "close", listener: () => void): unknown;
  off(event: "end" | "close", listener: () => void): unknown;
}

export interface TerminalLifecycleGuardOptions {
  readonly enabled: boolean;
  readonly attachStdin: boolean;
  readonly onRestore: (reason: LifecycleRestoreReason, context: LifecycleRestoreContext) => void;
  readonly proc?: LifecycleTargetProcess;
  readonly stdin?: LifecycleTargetStdin;
}

export interface TerminalLifecycleGuard {
  install(): void;
  uninstall(): void;
  isInstalled(): boolean;
}

const TERMINATION_SIGNALS: readonly TerminationSignal[] = ["SIGINT", "SIGTERM", "SIGHUP"];

const SIGNAL_EXIT_CODES: Record<TerminationSignal, number> = {
  SIGHUP: 1,
  SIGINT: 2,
  SIGTERM: 15,
};

/**
 * Create an idempotent lifecycle guard that attaches process/signal/stdin cleanup handlers
 * only while the screen owns the terminal (installed on `start()`, uninstalled on `stop()`,
 * `suspend()`, `dispose()`, or the first abnormal teardown trigger).
 */
export function createTerminalLifecycleGuard(
  options: TerminalLifecycleGuardOptions,
): TerminalLifecycleGuard {
  const proc: LifecycleTargetProcess = options.proc ?? process;
  const stdin: LifecycleTargetStdin = options.stdin ?? process.stdin;

  let installed = false;
  let exitRegistered = false;
  let uncaughtMonitorRegistered = false;
  let stdinRegistered = false;
  const registeredSignals: Array<{
    readonly signal: TerminationSignal;
    readonly handler: () => void;
  }> = [];

  const onExit = (): void => {
    uninstall();
    options.onRestore("exit", { willTerminate: true });
  };

  const onUncaughtMonitor = (): void => {
    uninstall();
    options.onRestore("fatal", { willTerminate: true });
  };

  const onStdinEof = (): void => {
    uninstall();
    options.onRestore("eof", { willTerminate: false });
  };

  const handleSignal = (signal: TerminationSignal): void => {
    // Uninstall first so listenerCount(signal) reflects only external listeners and
    // our exit/stdin/other signal handlers cannot re-enter or leak.
    uninstall();
    const willTerminate = proc.listenerCount(signal) === 0;
    try {
      options.onRestore("signal", { signal, willTerminate });
    } catch {
      // Never block default signal termination if restore fails.
    }
    if (!willTerminate) {
      // External listener(s) own signal disposition; leave normal Node semantics intact.
      return;
    }
    if (proc.platform !== "win32") {
      try {
        proc.kill(proc.pid, signal);
        return;
      } catch {
        // Fallback when kill(2) is restricted (e.g. seccomp/LSM).
      }
    }
    proc.exit(128 + SIGNAL_EXIT_CODES[signal]);
  };

  function install(): void {
    if (!options.enabled || installed) return;
    installed = true;

    try {
      proc.on("exit", onExit);
      exitRegistered = true;
    } catch {
      exitRegistered = false;
    }

    try {
      proc.on("uncaughtExceptionMonitor", onUncaughtMonitor);
      uncaughtMonitorRegistered = true;
    } catch {
      uncaughtMonitorRegistered = false;
    }

    for (const signal of TERMINATION_SIGNALS) {
      const handler = (): void => handleSignal(signal);
      try {
        proc.on(signal, handler);
        registeredSignals.push({ signal, handler });
      } catch {
        // Some platforms (e.g. Windows for SIGHUP) do not support every POSIX signal.
      }
    }

    if (options.attachStdin) {
      try {
        stdin.on("end", onStdinEof);
        stdin.on("close", onStdinEof);
        stdinRegistered = true;
      } catch {
        stdinRegistered = false;
      }
    }
  }

  function uninstall(): void {
    if (!installed) return;
    installed = false;

    if (exitRegistered) {
      exitRegistered = false;
      try {
        proc.off("exit", onExit);
      } catch {
        // Ignore teardown failures.
      }
    }

    if (uncaughtMonitorRegistered) {
      uncaughtMonitorRegistered = false;
      try {
        proc.off("uncaughtExceptionMonitor", onUncaughtMonitor);
      } catch {
        // Ignore teardown failures.
      }
    }

    while (registeredSignals.length > 0) {
      const entry = registeredSignals.pop()!;
      try {
        proc.off(entry.signal, entry.handler);
      } catch {
        // Ignore teardown failures.
      }
    }

    if (stdinRegistered) {
      stdinRegistered = false;
      try {
        stdin.off("end", onStdinEof);
      } catch {
        // Ignore teardown failures.
      }
      try {
        stdin.off("close", onStdinEof);
      } catch {
        // Ignore teardown failures.
      }
    }
  }

  return {
    install,
    uninstall,
    isInstalled: () => installed,
  };
}
