/**
 * Embedded server lifecycle: forks @prismshadow/penguin-server as an Electron
 * utilityProcess (same Node runtime, isolated from the main process), learns the actual
 * port from the PENGUIN_PORT_FILE announcement — waiting as long as the server is alive and
 * making progress (start-watch.ts) — probes HTTP readiness, and stops the server gracefully —
 * shutdown endpoint first (the only graceful path on Windows, where kill() is a hard
 * TerminateProcess), then SIGTERM-equivalent kill as fallback. A start that fails stops the
 * process it forked before it reports, so a retry finds the data root free.
 *
 * The server it starts is an ordinary one: the same environment `penguin server` would give
 * it, no credential of the shell's and no mode. The shell reaches it afterwards the way it
 * reaches any server on its data root — a session minted into the root, and the desktop link.
 */
import fs from "node:fs";
import path from "node:path";
import { app, utilityProcess } from "electron";
import type { UtilityProcess } from "electron";
import type { Profile } from "./app-identity.js";
import { embeddedCliEntry } from "./launcher.js";
import { osProxyEnv } from "./os-proxy.js";
import { choosePort, readPreferredPort, rememberPreferredPort } from "./port-memory.js";
import { workInProgress } from "./quit-question.js";
import type { WorkInProgress } from "./quit-question.js";
import type { StartStep } from "@prismshadow/penguin-server/start-progress";
import { superviseStart } from "./start-watch.js";
import { appOriginFor } from "./util.js";

export interface EmbeddedServer {
  child: UtilityProcess;
  /** App origin, e.g. `http://localhost:53187` (always localhost — 127.0.0.1 is the preview host). */
  origin: string;
}

/**
 * How long the server gets to answer HTTP once it has announced its port. The announcement is
 * made once the App is up, so this is a probe of a server that is ready, not a start budget —
 * the start itself has none (start-watch.ts).
 */
const HTTP_READY_TIMEOUT_MS = 10_000;
/** Grace period after the shutdown request (matches the server's own ≤5s wrap-up). */
const SHUTDOWN_GRACE_MS = 6_000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * The server bundle — forked by path. tsup emits @prismshadow/penguin-server as one
 * self-contained file in this package's dist/, so a source run and a packaged app fork the
 * same artifact from the same app-path-relative location (asar is off, see
 * electron-builder.yml, so it is a plain file either way).
 */
function serverEntryPath(): string {
  return path.join(app.getAppPath(), "dist", "server.js");
}

/**
 * Extra environment for the forked server. Windows packages carry MinGit under
 * resources/git (electron-builder extraResources): advertising its sh.exe as
 * PENGUIN_BUNDLED_SHELL gives the agent shell the same deterministic POSIX behavior as
 * the npm-installed package (core's shell resolver prefers a user-installed Git for
 * Windows from PATH, then this bundle, before falling back to PowerShell). An existing
 * value is respected.
 */
function bundledShellEnv(): Record<string, string> {
  if (process.platform !== "win32" || process.env.PENGUIN_BUNDLED_SHELL) return {};
  const sh = path.join(process.resourcesPath, "git", "usr", "bin", "sh.exe");
  return fs.existsSync(sh) ? { PENGUIN_BUNDLED_SHELL: sh } : {};
}

/** True once HTTP answers at `origin`; false when the process exits or the probe runs out. */
async function waitForHttp(origin: string, exited: () => boolean): Promise<boolean> {
  const deadline = Date.now() + HTTP_READY_TIMEOUT_MS;
  for (;;) {
    if (exited()) return false;
    try {
      // Any HTTP answer counts (the root may 302 on the preview host); manual redirect
      // keeps the probe from chasing hosts. The announcement this follows is made once the
      // App is up, so an answer here is the App's.
      const res = await fetch(`${origin}/`, {
        redirect: "manual",
        signal: AbortSignal.timeout(1000),
      });
      void res.body?.cancel();
      return true;
    } catch {
      // Not accepting yet.
    }
    if (Date.now() >= deadline) return false;
    await delay(100);
  }
}

/**
 * Starts the embedded server on the given data root — preferring last launch's port so
 * the app origin (and the renderer's origin-scoped localStorage: theme, language, …)
 * stays stable across launches, with PORT=0 as the fallback allocator. Resolves once HTTP
 * answers. The caller attaches its own
 * `child.on("exit", …)` restart policy after this resolves.
 *
 * Rejects with a ServerStartFailure (start-failure.ts) when the server exits, stalls, or does
 * not answer where it announced — after stopping the process, so nothing is left holding the
 * data root's `server.lock` for a retry to run into.
 */
export async function startEmbeddedServer(opts: {
  dataRoot: string;
  /** Which instance this is; the server reaches other machines' matching installation by it. */
  profile: Profile;
  /** Pinned web dist (packaged app), or null to leave it to the server's default lookup. */
  webDist: string | null;
  /**
   * Bundled CLI entry the server offers the Agents it runs (see launcher.ts's
   * embeddedCliEntry), or null to leave it to the server's own checkout lookup.
   */
  cliEntry: string | null;
  portFile: string;
  preferredPortFile: string;
  /** One chunk of the server's output, as it arrived on `stream`. */
  log: (chunk: string, stream: "stdout" | "stderr") => void;
  /** The start step the server reports it is on, each time it moves to another. */
  onStep?: (step: StartStep) => void;
}): Promise<EmbeddedServer> {
  fs.rmSync(opts.portFile, { force: true });
  const requestedPort = await choosePort(readPreferredPort(opts.preferredPortFile));
  const child = utilityProcess.fork(serverEntryPath(), [], {
    serviceName: "penguin-server",
    stdio: "pipe",
    env: {
      ...process.env,
      ...bundledShellEnv(),
      // OS proxy settings resolved at fork time (Electron resolveProxy) — only for the
      // proxy variables the environment leaves unset, never overriding existing values.
      // The server's "use system HTTP proxy" switch then governs whether they are used.
      ...(await osProxyEnv()),
      PENGUIN_HOME: opts.dataRoot,
      PENGUIN_PROFILE: opts.profile,
      ...(opts.webDist !== null ? { PENGUIN_WEB_DIST: opts.webDist } : {}),
      ...(opts.cliEntry !== null ? { PENGUIN_CLI_ENTRY: opts.cliEntry } : {}),
      HOST: "127.0.0.1",
      // Reached from outside only through a relay (Penguin Remote), whose last hop sets the
      // forwarded headers: trusting them is how the server knows the browser's https origin.
      // Loopback does not keep every web page off the port: a DNS-rebinding page and a preview
      // page on the loopback preview host reach it and may set any header on their own
      // same-origin requests. Neither holds the App's cookie, and the guards that keep the
      // preview host off the API read the raw Host, never a forwarded one. A page on another
      // origin can set none of these headers on a cross-origin request (it would need a
      // preflight the server never grants) or on a WebSocket handshake.
      PENGUIN_TRUST_PROXY: "1",
      // Penguin Remote's transition (05-ARCHITECTURE): a relay of the 0.2 line forwards the
      // browser's Origin unchanged, which is the relay's host rather than this one; the server
      // takes the request's own origin too while this is set. Goes with the transition at 0.3.0.
      PENGUIN_ACCEPT_OWN_ORIGIN: "1",
      PORT: String(requestedPort),
      PENGUIN_PORT_FILE: opts.portFile,
    },
  });
  const port = await superviseStart(child, {
    readPortFile: () => readText(opts.portFile),
    probeHttp: (announced, exited) => waitForHttp(appOriginFor(announced), exited),
    log: opts.log,
    ...(opts.onStep !== undefined ? { onStep: opts.onStep } : {}),
    now: Date.now,
    sleep: delay,
  });
  rememberPreferredPort(opts.preferredPortFile, port);
  return { child, origin: appOriginFor(port) };
}

/** A file's text, or null when it cannot be read (not written yet). */
function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

/**
 * What stopping a server would cut off (GET /api/desktop/work), or null when nothing is in
 * progress. A server that does not answer, or is too old to know, is taken to have nothing: a quit
 * must not wait on a server that is gone.
 */
export async function serverWork(
  origin: string,
  credential: string | null,
): Promise<WorkInProgress | null> {
  if (credential === null) return null;
  try {
    const res = await fetch(`${origin}/api/desktop/work`, {
      headers: { cookie: credential },
      signal: AbortSignal.timeout(3000),
    });
    return res.ok ? workInProgress(await res.json()) : null;
  } catch {
    return null;
  }
}

/**
 * Asks a server to stop: POST /api/desktop/shutdown with the shell's own credential (a cookie
 * header from mintShellCredential). True when the server accepted (202); false when it could
 * not be asked or refused. Used for the server the shell started and, before an update, for a
 * server of this installation someone else started.
 */
export async function requestServerShutdown(
  origin: string,
  credential: string | null,
): Promise<boolean> {
  if (credential === null) return false;
  try {
    const res = await fetch(`${origin}/api/desktop/shutdown`, {
      method: "POST",
      // The same-origin rule applies to every write; the shell's request is the App's own.
      headers: { cookie: credential, origin, "content-type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(3000),
    });
    void res.body?.cancel();
    return res.status === 202;
  } catch {
    return false;
  }
}

/**
 * Graceful stop: the shutdown endpoint (requestServerShutdown), wait out the server's wrap-up,
 * then kill as a last resort. Safe to call when the child already died.
 */
export async function stopEmbeddedServer(
  server: EmbeddedServer,
  credential: () => string | null,
): Promise<void> {
  let exited = false;
  const exit = new Promise<void>((resolve) =>
    server.child.once("exit", () => {
      exited = true;
      resolve();
    }),
  );
  // Unreachable (already dead or wedged) or refused: the kill below is the fallback.
  await requestServerShutdown(server.origin, credential());
  await Promise.race([exit, delay(SHUTDOWN_GRACE_MS)]);
  if (!exited) {
    server.child.kill();
    await Promise.race([exit, delay(2000)]);
  }
}
