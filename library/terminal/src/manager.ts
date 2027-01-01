/**
 * Terminal registry: create / look up / list / kill, plus the lifetime rules.
 *
 * Ownership is per user, not per project: a shell runs as the OS account hosting the server
 * and can read and write everything that account can, so it is not a project-scoped
 * resource and must never be reachable by another account. Within a user's shells, each
 * also records the conversation (Session) it was opened for — a label, not a permission:
 * it is what the Web App files a shell under, so one conversation never lists another's.
 *
 * Two lifetime rules matter:
 * - A session that has exited is kept for a short grace period instead of being dropped, so
 *   a reload right after `exit` still shows the final screen.
 * - A live session is *not* tied to any connection. Closing the tab leaves the shell (and
 *   whatever it is running) alive — that is the entire point of a server-side terminal.
 */
import fsp from "node:fs/promises";
import type { Resources, Opaque } from "@prismshadow/penguin-core/kernel";
import path from "node:path";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { runningJobs } from "./busy.js";
import { spawnHelperHint } from "./spawn-helper.js";
import { loadedNodePtyDir } from "./pty-module.js";
import {
  TerminalSession,
  expandHomePath,
  type CreateTerminalSessionOptions,
  type TerminalCommand,
  type TerminalNotice,
  type TerminalSessionInfo,
} from "./session.js";
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { TerminalPathFirst } from "./shell-startup.js";
import { DEFAULT_TERMINAL_LIMIT } from "@prismshadow/penguin-library-setting/resource-limits";
import type { UnpackAssets } from "./pty-module.js";

/** How long an exited session stays listable/attachable before it is disposed. */
export const EXITED_SESSION_GRACE_MS = 5 * 60 * 1000;
const KILL_GRACE_MS = 2000;
/** How long a command that is stopped has to end by itself: less than a close waits for it. */
const COMMAND_KILL_GRACE_MS = 1000;
/** How many ended commands the manager still says the end of, once their screens are gone. */
const ENDED_COMMANDS = 200;
/**
 * How long a server that stops waits for its shells to end by themselves. The desktop app gives the
 * whole stop six seconds before it kills the server.
 */
const HANGUP_GRACE_MS = 2000;
/** Cap per user; a runaway UI loop would otherwise fork shells until the box gives up. */
export const MAX_TERMINALS_PER_USER = DEFAULT_TERMINAL_LIMIT;

/**
 */
export interface CreateTerminalRequest {
  /** The scoped panel's first open reuses a live shell before allocating a new one. */
  reuseSession?: boolean;
  cwd: string;
  ownerUserId: string;
  /** The conversation the shell is opened for; absent or null for none. */
  sessionId?: string | null;
  name?: string;
  cols?: number;
  rows?: number;
  shell?: string;
  /** One command instead of a shell; its key names it in the conversation. */
  command?: TerminalCommand;
}

export class TerminalManager {
  /**
   * The kernel's resource registry, threaded to every session it creates: a native module
   * reaches the platform through it (pty-module.ts), and live ptys are registered in it so
   * a hot swap hands them to the next platform instead of killing them.
   */
  constructor(
    private readonly resources: Resources,
    private readonly opts: {
      graceMs?: number;
      maxOpen?: () => number;
      /** Where a pushed bundle's node-pty assets live (hmr.assetsDir); absent falls back to the packaged require. */
      assets?: () => string | null;
      /** Where an assets directory's archives are unpacked before a require anchors inside it (see pty-module.ts). */
      unpackAssets?: (dir: string) => string;
      /**
       * A pty this manager does not hold — served elsewhere and named in the id — asked
       * after the local registry says no, so `get` answers for it in the shape the
       * runtime's owner check reads.
       */
      beyond?: (id: string) => TerminalSession | undefined;
      /**
       * What leads each new shell's PATH once its startup files have run (the server's CLI
       * shim directory, see shell-startup.ts); read per terminal. Absent or null: nothing.
       */
      pathFirst?: () => TerminalPathFirst | null;
      /**
       * The line each new terminal shows first (see cli-notice.ts); read per terminal, so it
       * says what holds when that terminal opens. Absent or null: none.
       */
      notice?: () => TerminalNotice | null;
      /**
       * Whether new shells keep the server's PENGUIN_HOME / PENGUIN_WEB_DB because no shim
       * names the data root for `penguin` (CreateTerminalSessionOptions.inheritDataRoot).
       * Absent: false.
       */
      inheritDataRoot?: () => boolean;
    } = {},
  ) {}

  private get graceMs(): number {
    return this.opts.graceMs ?? EXITED_SESSION_GRACE_MS;
  }

  private readonly sessions = new Map<string, TerminalSession>();
  /** How commands ended, the oldest first: never what they printed. */
  private readonly endedCommands = new Map<string, TerminalSessionInfo>();
  private readonly reapTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Exit-listener unsubscribers, so quiesce() can detach this manager from delivered ptys. */
  private readonly exitUnsubs = new Set<() => void>();
  /** Paired unregister per pty (register's return): the only way an entry leaves the registry. */
  private readonly unregisters = new Map<string, () => void>();

  async create(request: CreateTerminalRequest): Promise<TerminalSession> {
    const cwd = await resolveCwd(request.cwd);

    const owned = this.list(request.ownerUserId).filter((session) => session.alive);
    // From here through track() no operation yields. Concurrent first opens therefore
    // see the preceding request's actual PTY, including when the user's quota is full.
    if (request.reuseSession && request.sessionId) {
      const existing = owned.findLast(
        (session) => session.info().sessionId === request.sessionId && session.command == null,
      );
      if (existing) return existing;
    }
    const { command } = request;
    const commandId =
      command === undefined
        ? null
        : commandName(request.ownerUserId, request.sessionId ?? "", command.key);
    if (commandId !== null && owned.some((session) => commandNameOf(session) === commandId)) {
      throw new HttpError(409, "command_running", "This command is still running.");
    }
    const limit = this.opts.maxOpen?.() ?? MAX_TERMINALS_PER_USER;
    if (owned.length >= limit) {
      throw new HttpError(
        429,
        "terminal_limit_reached",
        `You already have ${limit} open terminals. Close one first.`,
      );
    }

    // Unnamed terminals auto-increment per user ("tmp", "tmp 2", …): several shells in
    // the same directory would otherwise be indistinguishable in every list.
    let name = request.name;
    if (name === undefined) {
      const base = path.basename(cwd) || "terminal";
      const taken = new Set(owned.map((session) => session.info().name));
      name = base;
      for (let n = 2; taken.has(name); n += 1) name = `${base} ${n}`;
    }

    // Stable display number: smallest free among the user's live terminals, and it stays
    // with this terminal for life. (Positional numbering would renumber tabs on every
    // reorder — a dragged tab must keep its number so the user can see where it went.)
    const usedSeqs = new Set(
      owned.filter((session) => session.command == null).map((session) => session.seq),
    );
    let seq = 1;
    while (usedSeqs.has(seq)) seq += 1;

    const pathFirst = this.opts.pathFirst?.() ?? null;
    const notice = this.opts.notice?.() ?? null;
    const inheritDataRoot = this.opts.inheritDataRoot?.() ?? false;
    const options: CreateTerminalSessionOptions = {
      cwd,
      ownerUserId: request.ownerUserId,
      sessionId: request.sessionId ?? null,
      seq,
      name,
      ...(this.opts.assets !== undefined ? { assets: this.opts.assets } : {}),
      ...(this.opts.unpackAssets !== undefined ? { unpackAssets: this.opts.unpackAssets } : {}),
      ...(pathFirst !== null ? { pathFirst } : {}),
      ...(notice !== null ? { notice } : {}),
      ...(inheritDataRoot ? { inheritDataRoot } : {}),
      ...(request.cols !== undefined ? { cols: request.cols } : {}),
      ...(request.rows !== undefined ? { rows: request.rows } : {}),
      ...(request.shell !== undefined ? { shell: request.shell } : {}),
      ...(command !== undefined ? { command } : {}),
    };

    let session: TerminalSession;
    try {
      session = new TerminalSession(options);
    } catch (err) {
      // A bare "posix_spawnp failed." says nothing; when the cause is node-pty's
      // non-executable spawn-helper, name the file and the fix. A node-pty that loads on
      // nothing here already says so in a sentence of its own (pty-module.ts).
      const hint = spawnHelperHint(loadedNodePtyDir());
      const said = err instanceof Error ? err.message : String(err);
      throw new HttpError(
        500,
        "terminal_spawn_failed",
        (said.startsWith("Terminals cannot start")
          ? said
          : `Could not start ${command === undefined ? "a shell" : "the command"}: ${said}`) +
          (hint === null ? "" : ` (${hint})`),
      );
    }

    if (commandId !== null) this.endedCommands.delete(commandId);
    this.track(session);
    return session;
  }

  /**
   * The command a user ran under `key` in a conversation: the latest, running or ended. Its
   * screen is there while the terminal is; the end is remembered after it.
   */
  findCommand(
    userId: string,
    sessionId: string,
    key: string,
  ): { info: TerminalSessionInfo; screen: boolean } | null {
    const name = commandName(userId, sessionId, key);
    const session = this.list(userId).findLast((each) => commandNameOf(each) === name);
    if (session !== undefined) return { info: session.info(), screen: true };
    const info = this.endedCommands.get(name);
    return info === undefined ? null : { info, screen: false };
  }

  /**
   * Takes a session into this manager AND into the runtime's resource registry. The
   * registry is what makes a pty outlive a platform swap: it sits outside the reloadable
   * tree, so the shell keeps running and the next instance claims it back (see
   * hmr/resources.ts). The parked context carries only these ids.
   */
  private track(session: TerminalSession): void {
    this.sessions.set(session.id, session);
    this.exitUnsubs.add(session.onExit(() => this.ended(session)));
    this.unregisters.set(
      session.id,
      this.resources.register(resourceId(session.id), session, () => session.dispose()),
    );
  }

  private ended(session: TerminalSession): void {
    this.scheduleReap(session.id);
    const name = commandNameOf(session);
    if (name === null) return;
    const info = session.info();
    this.endedCommands.set(name, {
      ...info,
      exit: info.exit === null ? null : { ...info.exit, lastOutputLines: [] },
    });
    if (this.endedCommands.size > ENDED_COMMANDS) {
      this.endedCommands.delete(this.endedCommands.keys().next().value!);
    }
  }

  /**
   * Reclaims the sessions a previous instance parked. An id the registry no longer knows
   * is simply dropped: its shell died with the process that owned it, and a manager
   * holding a handle to nothing would only fail later, further from the cause.
   */
  adopt(ids: readonly string[]): void {
    for (const id of ids) {
      const session = this.resources.claim<TerminalSession>(resourceId(id));
      if (session === undefined) continue;
      this.sessions.set(session.id, session);
      this.exitUnsubs.add(session.onExit(() => this.ended(session)));
      // Re-register under THIS generation: the overwrite retires the previous owner's
      // paired unregister (it no-ops from now on), and ours becomes the live one — the
      // registry's ownership rule, applied to adoption.
      this.unregisters.set(
        session.id,
        this.resources.register(resourceId(session.id), session, () => session.dispose()),
      );
      // Died during the swap freeze: its exit fired into the PREVIOUS generation (whose
      // listeners are detached by then), so this listener will never fire — reap it here
      // or nobody ever releases its registry entry.
      if (!session.alive) this.scheduleReap(session.id);
    }
  }

  /**
   * Park-side detach (hot swap only — never process exit): the ptys are DELIVERED to the
   * next App through the registry, so this manager must stop acting on them. Exit
   * listeners are unsubscribed (the successor adopts and re-listens), and every pending
   * reap — each targeting an already-dead session that was therefore NOT parked for
   * adoption — runs immediately instead of firing later from a dead generation, where it
   * would release a registry id out from under whoever owns it next.
   */
  quiesce(): void {
    for (const unsub of this.exitUnsubs) unsub();
    this.exitUnsubs.clear();
    for (const [id, timer] of this.reapTimers) {
      clearTimeout(timer);
      this.sessions.delete(id);
      // Unregister disposes as it removes — one call, paired and identity-safe.
      this.unregisters.get(id)?.();
      this.unregisters.delete(id);
    }
    this.reapTimers.clear();
  }

  /** Handle ids for the parked context document — live sessions only. */
  handleIds(): string[] {
    return [...this.sessions.values()].filter((s) => s.alive).map((s) => s.id);
  }

  /** Looks up a session, enforcing ownership. Unknown and not-yours are both 404 — no probing. */
  require(id: string, userId: string): TerminalSession {
    const session = this.sessions.get(id);
    if (!session || session.ownerUserId !== userId) {
      throw new HttpError(404, "terminal_not_found", "Terminal does not exist or has been closed.");
    }
    return session;
  }

  get(id: string): TerminalSession | undefined {
    return this.sessions.get(id) ?? this.opts.beyond?.(id);
  }

  list(userId: string): TerminalSession[] {
    return [...this.sessions.values()]
      .filter((session) => session.ownerUserId === userId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  listInfo(userId: string): TerminalSessionInfo[] {
    return this.list(userId).map((session) => session.info());
  }

  /** The names of the programs in each live terminal, of every user, that has some (busy.ts). */
  runningJobs(): Promise<string[][]> {
    const live = [...this.sessions.values()].filter((session) => session.alive);
    return runningJobs(live.map((session) => session.info().pid));
  }

  /** Files one of the user's shells under another conversation (a self-healed Session id). */
  reown(id: string, userId: string, sessionId: string | null): TerminalSession {
    const session = this.require(id, userId);
    session.setSession(sessionId);
    return session;
  }

  kill(id: string, userId: string): void {
    const session = this.require(id, userId);
    session.kill();
    // A command's card goes on showing its screen and how it ended, so it keeps the usual grace.
    if (session.command != null)
      setTimeout(() => session.killCommand(), COMMAND_KILL_GRACE_MS).unref();
    else this.scheduleReap(id, KILL_GRACE_MS);
  }

  /** Closing from the manager waits until the live slot is released, including a shell ignoring HUP. */
  async closeInSession(id: string, userId: string, sessionId: string): Promise<boolean> {
    const session = this.require(id, userId);
    if (!session.alive || session.info().sessionId !== sessionId) return false;
    this.kill(id, userId);
    if (session.alive) {
      await new Promise<void>((resolve, reject) => {
        const unsubscribe = session.onExit(() => {
          clearTimeout(timer);
          unsubscribe();
          resolve();
        });
        const timer = setTimeout(() => {
          unsubscribe();
          if (session.alive) reject(new Error("The terminal is still closing."));
          else resolve();
        }, KILL_GRACE_MS);
        timer.unref?.();
      });
    }
    return true;
  }

  /** Drops the session once nothing can usefully be read from it any more. */
  private scheduleReap(id: string, delayMs = this.graceMs): void {
    const existing = this.reapTimers.get(id);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.reapTimers.delete(id);
      this.sessions.delete(id);
      // The paired unregister both removes the entry and disposes the session ("out of
      // the registry means shut down"), and only ever acts on our own registration — a
      // reap can never touch an entry a successor re-registered.
      this.unregisters.get(id)?.();
      this.unregisters.delete(id);
    }, delayMs);
    timer.unref?.();
    this.reapTimers.set(id, timer);
  }

  /**
   * Before a shutdown: asks every shell to end, and waits until they have or `graceMs` is over. A
   * shell passes the hangup on to its jobs, those in the background and the stopped ones too; one
   * that is killed leaves them running, with the ports they hold. {@link disposeAll} kills what is
   * left: a server started under `nohup` hands its deafness to the hangup on to its shells.
   */
  async hangUpAll(graceMs = HANGUP_GRACE_MS): Promise<void> {
    const ended = [...this.sessions.values()]
      .filter((session) => session.alive)
      .map((session) => {
        const end = new Promise<void>((resolve) => session.onExit(() => resolve()));
        session.kill();
        return end;
      });
    if (ended.length === 0) return;
    let timer: NodeJS.Timeout | undefined;
    const over = new Promise<void>((resolve) => (timer = setTimeout(resolve, graceMs)));
    await Promise.race([Promise.all(ended), over]);
    clearTimeout(timer);
  }

  /** Server shutdown: every pty is a child process and must not outlive us. */
  disposeAll(): void {
    for (const timer of this.reapTimers.values()) clearTimeout(timer);
    this.reapTimers.clear();
    for (const session of this.sessions.values()) session.dispose();
    this.sessions.clear();
  }
}

/** One user's one command in one conversation. */
function commandName(userId: string, sessionId: string, key: string): string {
  return JSON.stringify([userId, sessionId, key]);
}

function commandNameOf(session: TerminalSession): string | null {
  // `== null`: a shell handed over by a build from before commands has no such field.
  if (session.command == null) return null;
  return commandName(session.ownerUserId, session.info().sessionId ?? "", session.command.key);
}

/** Expands `~`, requires an absolute path, and verifies it is a readable directory. */
async function resolveCwd(input: string): Promise<string> {
  const expanded = expandHomePath((input ?? "").trim() || "~");
  // A relative path would silently resolve against the *server process* cwd — never what
  // the caller meant, and it leaks where the server was started from.
  if (!path.isAbsolute(expanded)) {
    throw new HttpError(400, "cwd_not_absolute", `Working directory must be absolute: ${expanded}`);
  }
  let real: string;
  try {
    real = await fsp.realpath(expanded);
  } catch {
    throw new HttpError(400, "cwd_not_found", `Directory does not exist: ${expanded}`);
  }
  const stat = await fsp.stat(real);
  if (!stat.isDirectory()) {
    throw new HttpError(400, "cwd_not_a_dir", `Not a directory: ${real}`);
  }
  return real;
}

/** Registry key for a session's live pty (namespaced so kinds cannot collide). */
function resourceId(sessionId: string): string {
  return `terminal:${sessionId}`;
}

/** A live pty: a host-like object (it owns a process), compared by name (`penguin#TerminalSession`). */
export type Terminal = Opaque<"TerminalSession", TerminalSession>;

/** Live ptys: the spawn primitive behind /api/terminals and the terminal WebSocket. */
@Interface()
export abstract class Terminals {
  abstract create(request: CreateTerminalRequest): Promise<Terminal>;
  abstract adopt(ids: readonly string[]): void;
  abstract quiesce(): void;
  abstract handleIds(): string[];
  abstract require(id: string, userId: string): Terminal;
  abstract get(id: string): Terminal | undefined;
  abstract list(userId: string): Terminal[];
  abstract listInfo(userId: string): TerminalSessionInfo[];
  /** The names of the programs in each live terminal, of every user, that has some. */
  abstract runningJobs(): Promise<string[][]>;
  abstract kill(id: string, userId: string): void;
  abstract disposeAll(): void;
}

/** The manager satisfies the contract; this keeps the two from drifting. */
export type _Check = TerminalManager extends Terminals ? true : never;
