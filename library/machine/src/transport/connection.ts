/**
 * One mouth per machine, and behind it ONE CONNECTION: every word this server speaks to a
 * machine leaves through the MachineConnection for that machine's address, and everything
 * it carries rides the single `ssh -T -D` session ssh-session.ts holds — a probe as a
 * command on its stdin, an installer or a tarball as a heredoc on the same stdin, the
 * machine's API as a channel dialled through the session's SOCKS port (socks.ts). There is
 * no forward process, no one-shot ssh per step, no scp: nothing opens a second connection
 * to a machine, however many callers ask and however often, because there is nothing that
 * could.
 *
 * The guarantee is AUTHORITY first — nothing outside machines/transport/ may open ssh, and
 * machines-transport-boundary.test.ts pins that — and then STRUCTURE: the connection is one,
 * and a second ask queues behind the first. The incident behind this seam (#561) grew where
 * it was absent — four call sites each opened their own channel, each judged the machine's
 * liveness from its own channel's state, and the judgements disagreed.
 *
 * THE ONE EXCEPTION is a Windows remote: sshd there hands commands to cmd.exe, and there is no
 * `sh` to hold a session on. `oneShot` and `copyTo` exist for that host alone — an install
 * runs the PowerShell installer on its own connection — and a Windows machine cannot be
 * connected (no session, no SOCKS, no API) until it has a shell to hold. Serialised per
 * machine all the same (lane.ts).
 *
 * The handle is stateless on purpose: per-machine state stays in ssh-session.ts, keyed by
 * address, so holding a MachineConnection costs nothing and dropping one leaks nothing. The
 * address is always `ssh:<alias>` — the one spelling every registry in machines/ uses.
 *
 * LIFETIME. A session a passing command opened is transient and idles out; one a connect
 * asked to HOLD is kept — reopened by the transport itself when it drops, until a disconnect
 * closes it. Sessions belong to the generation that opened them: a platform generation on its
 * way out closes all of its own (closeAllConnections), and the next re-holds what the record
 * says was held. No session is ever closed by a pid remembered from before.
 *
 * CUT. A target built for this server's automatic work carries that work's signal (commands.ts's
 * RemoteTarget). When the work is cut, its running command ends the session it rode, its requests
 * are destroyed, and nothing more is started for it — a person's job on that machine then has
 * the connection to itself at once.
 */
import http from "node:http";
import type net from "node:net";
import type { Duplex } from "node:stream";
import { run, runWithInput } from "./exec.js";
import {
  STOPPED,
  closeAllShells,
  closeShell,
  currentSessionRegistry,
  heldSessionOf as heldSshSessionOf,
  holdShell,
  isHeld,
  notifySessionChange,
  openShell,
  runOnShell,
  sessionOf as sshSessionOf,
} from "./ssh-session.js";
import type { ShellSession } from "./ssh-session.js";
import { SysClient, type SysEndpoint } from "./sys-client.js";
import { dialThroughSocks } from "./socks.js";
import { inLane } from "./lane.js";
import { noteSignIn, signInFor } from "./login.js";
import { scpArgs, sshArgs } from "../commands.js";
import type { ExecResult } from "./exec.js";
import type { RemoteTarget } from "../commands.js";

/**
 * Transport-agnostic handle to a remote machine, satisfied by both SSH (`MachineConnection`)
 * and Sys-over-HTTPS (`SysClient`).
 */
export interface MachineEndpoint {
  readonly address: string;
  exec(command: string): Promise<ExecResult>;
  stream(
    command: string,
    opts: { input: Buffer; onLine?: (line: string) => void; timeoutMs?: number },
  ): Promise<ExecResult>;
  dial(remotePort: number): Promise<Duplex>;
  agent(remotePort: number): http.Agent;
}

/**
 * The verbs a caller speaks to a machine with — what install-server.ts is written against,
 * so a test can hand it a scripted channel instead of a real one.
 */
export interface MachineChannel {
  exec(command: string): Promise<ExecResult>;
  stream(
    command: string,
    opts: { input: Buffer; onLine?: (line: string) => void; timeoutMs?: number },
  ): Promise<ExecResult>;
  oneShot(command: string, opts?: { timeoutMs?: number; input?: Buffer }): Promise<ExecResult>;
  copyTo(localFiles: string[], remoteDir: string): Promise<ExecResult>;
}

/** Enough for an installer to download a release, or a store to cross a slow link. */
const BULK_TIMEOUT_MS = 10 * 60_000;
const SYS_OPEN_TIMEOUT_MS = 30_000;
const SYS_OUTAGE_PROBE_MS = 3_000;
const SYS_ENDPOINTS_RESOURCE_ID = "machines.sysEndpoints";

interface StoredSysEndpoint {
  id: number;
  endpoint: SysEndpoint;
}

interface SysEndpointRegistryState {
  nextId: number;
  entries: Map<string, StoredSysEndpoint>;
}

interface ActiveSysSession {
  bindingId: number;
  endpoint: SysEndpoint;
  client: SysClient;
  session: ShellSession;
  held: boolean;
}

interface PendingSysOpen {
  ctrl: AbortController;
  promise: Promise<{ ok: true; active: ActiveSysSession } | { ok: false; detail: string }>;
}

const fallbackSysState: SysEndpointRegistryState = {
  nextId: 1,
  entries: new Map<string, StoredSysEndpoint>(),
};
const sysSessions = new Map<string, ActiveSysSession>();
const sysOpening = new Map<string, PendingSysOpen>();
let nextSysSessionId = 1;

/**
 * Resolves the cross-generation `SysEndpoint` registry backed by `Hmr.resources` whenever
 * `attachSessionRegistry(resources)` has wired one, migrating any pre-boot entries and
 * keeping `nextId` monotonic across hot pushes even after unregistrations.
 */
function sysEndpointRegistry(): SysEndpointRegistryState {
  const reg = currentSessionRegistry();
  if (reg === null) return fallbackSysState;
  let shared = reg.claim<SysEndpointRegistryState>(SYS_ENDPOINTS_RESOURCE_ID);
  if (shared === undefined) {
    shared = { nextId: fallbackSysState.nextId, entries: new Map<string, StoredSysEndpoint>() };
    reg.register(SYS_ENDPOINTS_RESOURCE_ID, shared);
  }
  if (fallbackSysState.nextId > shared.nextId) shared.nextId = fallbackSysState.nextId;
  if (fallbackSysState.entries.size > 0) {
    for (const [k, v] of fallbackSysState.entries) {
      if (!shared.entries.has(k)) {
        const id = v.id >= shared.nextId ? v.id : shared.nextId++;
        if (id >= shared.nextId) shared.nextId = id + 1;
        shared.entries.set(k, { id, endpoint: v.endpoint });
      }
    }
    fallbackSysState.entries.clear();
  }
  return shared;
}

function sysEndpointStore(): Map<string, StoredSysEndpoint> {
  return sysEndpointRegistry().entries;
}

function normalizeSysAddress(addressOrAlias: string): string {
  const trimmed = addressOrAlias.trim();
  const alias = trimmed.startsWith("sys:") ? trimmed.slice(4) : trimmed;
  if (alias === "" || alias.startsWith("ssh:")) {
    throw new Error(`Invalid SysEndpoint address: ${addressOrAlias}`);
  }
  return `sys:${alias}`;
}

export function aliasOfAddress(address: string): string {
  if (address.startsWith("sys:")) return address.slice(4);
  if (address.startsWith("ssh:")) return address.slice(4);
  return address;
}

export function registerSysEndpoint(addressOrAlias: string, endpoint: SysEndpoint): string {
  const address = normalizeSysAddress(addressOrAlias);
  // Retire any client/session bound to a previous registration at this alias before rebinding.
  closeSysSession(address);
  const reg = sysEndpointRegistry();
  reg.entries.set(address, { id: reg.nextId++, endpoint });
  return address;
}

export function unregisterSysEndpoint(addressOrAlias: string): void {
  const address = normalizeSysAddress(addressOrAlias);
  sysEndpointStore().delete(address);
  fallbackSysState.entries.delete(address);
  closeSysSession(address);
}

export function sysEndpointOf(address: string): SysEndpoint | null {
  return sysEndpointStore().get(address)?.endpoint ?? null;
}

export function sysBindingIdOf(address: string): number | null {
  return sysEndpointStore().get(address)?.id ?? null;
}

export function listSysEndpoints(): Array<{
  address: string;
  alias: string;
  endpoint: SysEndpoint;
}> {
  return [...sysEndpointStore().entries()].map(([address, stored]) => ({
    address,
    alias: aliasOfAddress(address),
    endpoint: stored.endpoint,
  }));
}

function closeSysSession(address: string): void {
  const opening = sysOpening.get(address);
  if (opening !== undefined) {
    sysOpening.delete(address);
    opening.ctrl.abort();
  }
  const active = sysSessions.get(address);
  if (active === undefined) return;
  sysSessions.delete(address);
  active.client.close();
  if (active.held) notifySessionChange(address, false);
}

function raceCallerAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
  onAborted: () => T,
): Promise<T> {
  if (signal === undefined) return promise;
  if (signal.aborted) return Promise.resolve(onAborted());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => resolve(onAborted());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener("abort", onAbort);
        resolve(signal.aborted ? onAborted() : val);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

async function retireSysSessionOnOutage(
  address: string,
  active: ActiveSysSession,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted || sysSessions.get(address) !== active) return;
  try {
    await active.client.health({ signal: AbortSignal.timeout(SYS_OUTAGE_PROBE_MS) });
  } catch {
    if (sysSessions.get(address) === active) closeSysSession(address);
  }
}

async function openSysSession(
  address: string,
  hold: boolean,
  signal?: AbortSignal,
  pinnedBindingId?: number,
): Promise<{ ok: true; active: ActiveSysSession } | { ok: false; detail: string }> {
  if (signal?.aborted === true) return { ok: false, detail: STOPPED.output };
  const store = sysEndpointStore();
  const stored = store.get(address);
  if (stored === undefined) {
    return { ok: false, detail: `No SysEndpoint registered for ${address}` };
  }
  if (pinnedBindingId !== undefined && stored.id !== pinnedBindingId) {
    return { ok: false, detail: `SysEndpoint registration for ${address} changed` };
  }
  const { id: bindingId, endpoint } = stored;

  const existing = sysSessions.get(address);
  if (existing !== undefined && existing.bindingId === bindingId) {
    if (hold) {
      // Revalidate control-plane reachability on explicit hold/connect so sustained outages surface.
      try {
        const timeout = AbortSignal.timeout(SYS_OPEN_TIMEOUT_MS);
        await existing.client.health({
          signal: signal !== undefined ? AbortSignal.any([signal, timeout]) : timeout,
        });
      } catch (err) {
        if (signal?.aborted) return { ok: false, detail: STOPPED.output };
        if (sysSessions.get(address) === existing) closeSysSession(address);
        return { ok: false, detail: err instanceof Error ? err.message : String(err) };
      }
      if (signal?.aborted || sysSessions.get(address) !== existing) {
        return { ok: false, detail: STOPPED.output };
      }
      if (sysEndpointStore().get(address)?.id !== bindingId) {
        return { ok: false, detail: `SysEndpoint registration for ${address} changed` };
      }
      if (!existing.held) {
        existing.held = true;
        notifySessionChange(address, true);
      }
    }
    return { ok: true, active: existing };
  }

  let attempt = sysOpening.get(address);
  if (attempt === undefined) {
    const ctrl = new AbortController();
    const entry: PendingSysOpen = {
      ctrl,
      promise: Promise.resolve({ ok: false, detail: STOPPED.output }),
    };
    entry.promise = (async () => {
      const client = new SysClient({
        ...endpoint,
        address,
        appTransport: endpoint.appTransport ?? "direct-tls",
      });
      try {
        await client.health({
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(SYS_OPEN_TIMEOUT_MS)]),
        });
        if (
          ctrl.signal.aborted ||
          sysOpening.get(address) !== entry ||
          sysEndpointStore().get(address)?.id !== bindingId
        ) {
          client.close();
          return { ok: false as const, detail: STOPPED.output };
        }
        const active: ActiveSysSession = {
          bindingId,
          endpoint,
          client,
          session: { pid: nextSysSessionId++, socksPort: 0 },
          held: false,
        };
        sysSessions.set(address, active);
        return { ok: true as const, active };
      } catch (err) {
        client.close();
        if (ctrl.signal.aborted) return { ok: false as const, detail: STOPPED.output };
        return {
          ok: false as const,
          detail: err instanceof Error ? err.message : String(err),
        };
      } finally {
        if (sysOpening.get(address) === entry) sysOpening.delete(address);
      }
    })();
    sysOpening.set(address, entry);
    attempt = entry;
  }

  const res = await raceCallerAbort(attempt.promise, signal, () => ({
    ok: false as const,
    detail: STOPPED.output,
  }));
  if (!res.ok) return res;
  if (signal?.aborted || sysSessions.get(address) !== res.active) {
    return { ok: false, detail: STOPPED.output };
  }
  if (
    res.active.bindingId !== bindingId ||
    (pinnedBindingId !== undefined && res.active.bindingId !== pinnedBindingId) ||
    sysEndpointStore().get(address)?.id !== bindingId
  ) {
    return { ok: false, detail: `SysEndpoint registration for ${address} changed` };
  }
  if (hold && !res.active.held) {
    res.active.held = true;
    notifySessionChange(address, true);
  }
  return res;
}

export function connectionSessionOf(address: string): ShellSession | null {
  if (address.startsWith("sys:")) return sysSessions.get(address)?.session ?? null;
  return sshSessionOf(address);
}

export function heldConnectionSessionOf(address: string): ShellSession | null {
  if (address.startsWith("sys:")) {
    const active = sysSessions.get(address);
    return active !== undefined && active.held ? active.session : null;
  }
  return heldSshSessionOf(address);
}

/**
 * The agents each piece of cut-able work made, destroyed together when it is cut: one abort
 * listener per signal however many agents the work asks for, which an AbortSignal would
 * otherwise warn about past ten.
 */
const agentsOf = new WeakMap<AbortSignal, Set<http.Agent>>();

function destroyOnCut(signal: AbortSignal, agent: http.Agent): void {
  let agents = agentsOf.get(signal);
  if (agents === undefined) {
    const made = new Set<http.Agent>();
    signal.addEventListener("abort", () => made.forEach((each) => each.destroy()), { once: true });
    agentsOf.set(signal, made);
    agents = made;
  }
  agents.add(agent);
}

export class MachineConnection implements MachineChannel, MachineEndpoint {
  readonly address: string;

  constructor(readonly target: RemoteTarget) {
    // Address-less targets stay strictly on SSH so a registered `sys:` alias can never hijack
    // or fall back into an SSH host of the same short name.
    this.address = target.address ?? `ssh:${target.alias}`;
  }

  get #isSys(): boolean {
    return this.address.startsWith("sys:");
  }

  /** The signal of the work this target was built for, as a shell command's option. */
  #cut(): { signal?: AbortSignal } {
    return this.target.signal === undefined ? {} : { signal: this.target.signal };
  }

  /** A command over the session — queued on SSH, or concurrent `v5.channel.k8s.io` on Sys. */
  async exec(command: string): Promise<ExecResult> {
    if (this.#isSys) {
      const pinned = this.target.sysBindingId;
      const opened = await openSysSession(this.address, false, this.target.signal, pinned);
      if (!opened.ok) {
        return { code: 255, stdout: "", stderr: opened.detail, timedOut: false };
      }
      const res = await opened.active.client.exec(command, this.#cut());
      if (pinned !== undefined && sysEndpointStore().get(this.address)?.id !== pinned) {
        return {
          code: 255,
          stdout: "",
          stderr: `SysEndpoint registration for ${this.address} changed`,
          timedOut: false,
        };
      }
      if (res.code !== 0) {
        await retireSysSessionOnOutage(this.address, opened.active, this.target.signal);
      }
      return res;
    }
    const result = await runOnShell(this.address, this.target, command, this.#cut());
    return { code: result.code, stdout: result.output, stderr: "", timedOut: false };
  }

  /**
   * A command that reads `input` from its stdin — an installer script, a tarball — over the
   * same session. `onLine` relays the far side's progress as it arrives.
   */
  async stream(
    command: string,
    opts: { input: Buffer; onLine?: (line: string) => void; timeoutMs?: number },
  ): Promise<ExecResult> {
    if (this.#isSys) {
      const pinned = this.target.sysBindingId;
      const opened = await openSysSession(this.address, false, this.target.signal, pinned);
      if (!opened.ok) {
        return { code: 255, stdout: "", stderr: opened.detail, timedOut: false };
      }
      const res = await opened.active.client.stream(command, {
        input: opts.input,
        ...(opts.onLine === undefined ? {} : { onLine: opts.onLine }),
        timeoutMs: opts.timeoutMs ?? BULK_TIMEOUT_MS,
        ...this.#cut(),
      });
      if (pinned !== undefined && sysEndpointStore().get(this.address)?.id !== pinned) {
        return {
          code: 255,
          stdout: "",
          stderr: `SysEndpoint registration for ${this.address} changed`,
          timedOut: false,
        };
      }
      if (res.code !== 0) {
        await retireSysSessionOnOutage(this.address, opened.active, this.target.signal);
      }
      return res;
    }
    const result = await runOnShell(this.address, this.target, command, {
      input: opts.input,
      ...(opts.onLine === undefined ? {} : { onLine: opts.onLine }),
      timeoutMs: opts.timeoutMs ?? BULK_TIMEOUT_MS,
      ...this.#cut(),
    });
    return { code: result.code, stdout: result.output, stderr: "", timedOut: false };
  }

  /** Brings the session up, or says why it cannot be. Transient: it idles out unused. */
  async open(): Promise<{ ok: true; session: ShellSession } | { ok: false; detail: string }> {
    if (this.#isSys) {
      const opened = await openSysSession(
        this.address,
        false,
        this.target.signal,
        this.target.sysBindingId,
      );
      return opened.ok ? { ok: true, session: opened.active.session } : opened;
    }
    return openShell(this.address, this.target);
  }

  /** Brings the session up and KEEPS it — see the module doc — or says why it cannot be. */
  async hold(): Promise<{ ok: true; session: ShellSession } | { ok: false; detail: string }> {
    if (this.#isSys) {
      const opened = await openSysSession(
        this.address,
        true,
        this.target.signal,
        this.target.sysBindingId,
      );
      return opened.ok ? { ok: true, session: opened.active.session } : opened;
    }
    return holdShell(this.address, this.target);
  }

  /** Whether the session to this machine is a held one. */
  held(): boolean {
    if (this.#isSys) return sysSessions.get(this.address)?.held === true;
    return isHeld(this.address);
  }

  /** The session while it is up. */
  session(): ShellSession | null {
    return connectionSessionOf(this.address);
  }

  /** A connection to `127.0.0.1:<remotePort>` as seen from the machine — a channel in the session. */
  async dial(remotePort: number, pinnedBindingId?: number): Promise<Duplex> {
    if (this.#isSys) {
      const pinned = pinnedBindingId ?? this.target.sysBindingId;
      if (pinned !== undefined && sysEndpointStore().get(this.address)?.id !== pinned) {
        throw new Error(`SysEndpoint registration for ${this.address} changed`);
      }
      const opened = await openSysSession(this.address, false, this.target.signal, pinned);
      if (!opened.ok) throw new Error(opened.detail);
      if (pinned !== undefined && opened.active.bindingId !== pinned) {
        throw new Error(`SysEndpoint registration for ${this.address} changed`);
      }
      try {
        return await opened.active.client.dial(
          remotePort,
          this.target.signal !== undefined ? { signal: this.target.signal } : undefined,
        );
      } catch (err) {
        await retireSysSessionOnOutage(this.address, opened.active, this.target.signal);
        throw err;
      }
    }
    const opened = await this.open();
    if (!opened.ok) throw new Error(opened.detail);
    return dialThroughSocks(opened.session.socksPort, "127.0.0.1", remotePort);
  }

  /** An http.Agent whose every socket is a dial through the session — for node:http callers. */
  agent(remotePort: number): http.Agent {
    const agent = new http.Agent({ keepAlive: false });
    const signal = this.target.signal;
    if (signal !== undefined) destroyOnCut(signal, agent);
    const pinnedSys = this.#isSys
      ? (this.target.sysBindingId ?? sysEndpointStore().get(this.address)?.id)
      : undefined;
    (agent as unknown as { createConnection: unknown }).createConnection = (
      _options: unknown,
      callback: (err: Error | null, socket?: Duplex) => void,
    ) => {
      if (signal?.aborted === true) {
        callback(new Error(STOPPED.output));
        return;
      }
      if (this.#isSys && pinnedSys === undefined) {
        callback(new Error(`No SysEndpoint registered for ${this.address}`));
        return;
      }
      this.dial(remotePort, pinnedSys).then(
        (socket) => {
          if (signal?.aborted === true) {
            socket.destroy();
            callback(new Error(STOPPED.output));
            return;
          }
          callback(null, socket);
        },
        (err: unknown) => callback(err instanceof Error ? err : new Error(String(err))),
      );
    };
    return agent;
  }

  /**
   * WINDOWS REMOTES ONLY (see the module doc): a command on its own ssh connection, with an
   * optional stdin payload. Serialised per machine; refused on `sys:` endpoints.
   */
  oneShot(command: string, opts: { timeoutMs?: number; input?: Buffer } = {}): Promise<ExecResult> {
    if (this.#isSys) {
      return Promise.resolve({
        code: 1,
        stdout: "",
        stderr: "oneShot is unsupported on sys endpoints",
        timedOut: false,
      });
    }
    const args = sshArgs(this.target, command);
    const timeout = opts.timeoutMs === undefined ? {} : { timeoutMs: opts.timeoutMs };
    return inLane(this.address, () =>
      this.#signedIn("ssh", (launch) =>
        opts.input !== undefined
          ? runWithInput("ssh", args, { input: opts.input, ...timeout, ...launch })
          : run("ssh", args, { ...timeout, ...launch }),
      ),
    );
  }

  /** WINDOWS REMOTES ONLY: local files copied into a remote directory over scp; refused on `sys:`. */
  copyTo(localFiles: string[], remoteDir: string): Promise<ExecResult> {
    if (this.#isSys) {
      return Promise.resolve({
        code: 1,
        stdout: "",
        stderr: "copyTo is unsupported on sys endpoints",
        timedOut: false,
      });
    }
    return inLane(this.address, () =>
      this.#signedIn("scp", (launch) =>
        run("scp", scpArgs(this.target, localFiles, remoteDir), launch),
      ),
    );
  }

  /**
   * A one-off ssh or scp, signed in the way this machine signs in (login.ts): refused before it
   * starts when it may not be, and a refused password remembered when ssh's own exit says so.
   */
  async #signedIn(
    program: "ssh" | "scp",
    start: (launch: { env?: NodeJS.ProcessEnv; detached?: boolean }) => Promise<ExecResult>,
  ): Promise<ExecResult> {
    // Cut work starts nothing more, here as on the session.
    if (this.target.signal?.aborted === true) {
      return { code: 255, stdout: "", stderr: `${STOPPED.output}\n`, timedOut: false };
    }
    const login = await signInFor(this.target);
    if (!login.ok) return { code: 255, stdout: "", stderr: `${login.detail}\n`, timedOut: false };
    const { env, detached } = login.signIn;
    const result = await start({ ...(env === undefined ? {} : { env }), detached });
    // 255 is ssh's own failure (scp passes ssh's on as 1, with ssh's words on its stderr).
    if (result.code === 255 || (program === "scp" && result.code !== 0)) {
      noteSignIn(this.target, login.signIn, result.stderr);
    }
    return result;
  }
}

/** The machine's connection handle. Cheap: state lives in the per-address registry. */
export function connectionTo(target: RemoteTarget): MachineConnection {
  return new MachineConnection(target);
}

/**
 * Lets go of the connection to a machine, held or not. By address rather than on the handle:
 * a disconnect can outlive the resolvability of its target (an alias removed from the ssh
 * config still has a session to close). Only this generation's own registry is consulted —
 * there is deliberately no way to close a session by a pid remembered from before.
 */
export function closeConnectionTo(address: string): void {
  if (address.startsWith("sys:")) {
    closeSysSession(address);
    return;
  }
  closeShell(address);
}

/** Every connection this generation opened, closed — the platform's dispose effect. */
export function closeAllConnections(): void {
  for (const address of [...sysOpening.keys(), ...sysSessions.keys()]) closeSysSession(address);
  closeAllShells();
}
