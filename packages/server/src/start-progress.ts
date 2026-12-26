/**
 * Start progress, for the process that started this server and waits for its port announcement
 * (PENGUIN_PORT_FILE — the desktop app). The announcement comes once the App is up, which on a
 * first start, a big data root or a machine busy scanning new files can take a while; these lines
 * are how the waiting process tells a slow start from a stuck one, and what it shows meanwhile.
 *
 *   [server] starting: migrate-data-root
 *   [server] starting: migrate-data-root (10 s)
 *
 * One line when a step begins, and the same line again every START_HEARTBEAT_MS while it lasts,
 * with the seconds the step has taken so far: a heartbeat that also says where the time goes. A
 * heartbeat that stops means the process stopped turning its event loop — blocked in synchronous
 * work, or wedged. The step is an id, not a sentence: the reader words it in its own language.
 *
 * Printed only when a port file is configured: a server run from a terminal prints what it always
 * has. Side-effect free on import, so the desktop app reads the same format through this
 * package's `./start-progress` subpath.
 */

/** The start steps, in the order the process entry (index.ts) runs them. */
export const START_STEPS = [
  /** Checking that no other server holds the data root (server.lock). */
  "check-lock",
  /** The data root's one-time layout migration. */
  "migrate-data-root",
  /** Copying the harness image this program carries into the data root. */
  "sync-harness-image",
  /** Loading the installed plugins. */
  "load-plugins",
  /** Opening the database and building the platform. */
  "build-platform",
  /** Provisioning the admin and the default Project (a fresh root's longest step). */
  "seed-admin",
  /** Assembling the App's routes. */
  "build-app",
] as const;

export type StartStep = (typeof START_STEPS)[number];

/** How often a step that is still running says so. */
export const START_HEARTBEAT_MS = 5_000;

const PREFIX = "[server] starting: ";

/** The line for `step`, `elapsedMs` into it (none for the line that begins it). */
export function startProgressLine(step: StartStep, elapsedMs?: number): string {
  return elapsedMs === undefined
    ? `${PREFIX}${step}`
    : `${PREFIX}${step} (${Math.round(elapsedMs / 1000)} s)`;
}

/** The step a line of the server's output reports, or null when it is not a progress line. */
export function parseStartProgressLine(line: string): StartStep | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith(PREFIX)) return null;
  const id = trimmed.slice(PREFIX.length).split(" ", 1)[0] ?? "";
  return (START_STEPS as readonly string[]).includes(id) ? (id as StartStep) : null;
}

export interface StartProgress {
  /** A step begins: its line now, and its heartbeat from here on. */
  step(step: StartStep): void;
  /** Startup is over: no more lines. */
  done(): void;
}

export interface StartProgressOptions {
  /** False makes every call a no-op (no port file: nobody is waiting). */
  enabled: boolean;
  write?: (line: string) => void;
  now?: () => number;
  heartbeatMs?: number;
}

export function startProgress(opts: StartProgressOptions): StartProgress {
  if (!opts.enabled) return { step() {}, done() {} };
  const write = opts.write ?? ((line: string) => console.log(line));
  const now = opts.now ?? Date.now;
  const every = opts.heartbeatMs ?? START_HEARTBEAT_MS;
  let timer: NodeJS.Timeout | null = null;
  const stop = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  return {
    step(step) {
      stop();
      const since = now();
      write(startProgressLine(step));
      // Per step, so a heartbeat says how long THIS step has run. Unref'd: a start that fails
      // and leaves nothing else on the loop must still be able to exit.
      timer = setInterval(() => write(startProgressLine(step, now() - since)), every);
      timer.unref();
    },
    done: stop,
  };
}
