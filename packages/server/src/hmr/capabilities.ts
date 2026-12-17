/**
 * The runtime→platform capability contract: what the runtime publishes through the
 * resource registry for the booting platform to claim.
 *
 * The registry is the only channel the kernel offers a booting platform (ctx carries
 * `resources`, nothing else), and everything here is published for one of two reasons:
 *
 * - it is runtime MECHANISM the platform must not re-implement (authentication, the SSE
 *   channel hub, the proxy dispatcher — a pushed bundle carries its own copy of every
 *   module, so a bundle-side `applyProxySettings` would only update the bundle's copy of
 *   net/proxy.js, which never installed the process dispatcher);
 * - or it is a live object that must be ONE per process (the SQLite handle — web.db is
 *   single-writer; the ServerConfig object — the listen callback writes the real port
 *   back into it and every reader must observe that write).
 *
 * What a booting platform does when the capabilities are missing or wrong — refuse, or
 * run terminals-only for a declared bare kernel — is {@link HmrClaim}'s story, below.
 *
 * There is no reverse direction here: the runtime reaches the current App through the
 * instance `hmr.ensure()` already returns (in-process api members), never through the
 * registry.
 */
import type { DatabaseSync } from "node:sqlite";
import type { Resources, Opaque, ModuleClass } from "@prismshadow/penguin-core/kernel";
import type { ServerConfig } from "../config.js";
import type { AuthRuntimeState } from "@prismshadow/penguin-library-auth/runtime-state";
import { newAuthRuntimeState } from "@prismshadow/penguin-library-auth/runtime-state";
import {
  Channels,
  Clock,
  Config,
  Db,
  HmrControl,
  Log,
  Paths,
  Proxy,
  ResourceGroups,
} from "@prismshadow/penguin-library-http/host-ports";
import type { ChannelHub, Channel } from "@prismshadow/penguin-library-session/runtime/channel";
import type { ProxySettings } from "../net/proxy.js";
import type { HmrHost, Hmr as HmrControlOf } from "@prismshadow/penguin-hmr";
import type { PlatformApi } from "./platform.js";

/** The control object the entry built (hmrMain): `current()` and `upgrade()`. */
export type HmrControlApi = HmrControlOf<PlatformApi>;
import type { DesktopService } from "@prismshadow/penguin-library-setting/desktop-service";
import { Interface, Component, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";

/**
 * What one side of the seam speaks: a family, and a Go-style structural interface per
 * name — the member set a consumer depends on, not a version number.
 *
 * Live objects cannot be strict-parsed the way a parked context document is (a claim is a
 * cast), so this descriptor is the agreement that stands in for a schema. It is
 * structural for the same reason the kernel's iface is (see boot()'s method-set check):
 * satisfaction is implicit — anything carrying those members satisfies it — and it can be
 * verified against the LIVE object rather than trusted. A number cannot be: it says
 * nothing about what is actually there, it has to be remembered and bumped by hand, and
 * every bump is global, so widening `db` would decline a bundle that only ever touches
 * `terminal`. A member set narrows that automatically: adding a member cannot break a
 * consumer that never named it, and removing one is caught by name at the claim.
 *
 * `family` names whose vocabulary these interface names belong to. Two descriptors of
 * different families share nothing — the same name means something else over there — so a
 * platform that does not want to inherit penguin's interfaces changes its family and
 * inherits none of them, rather than having to disagree with each entry one by one.
 */
export interface Interfaces {
  /** Whose vocabulary the names below belong to; {@link PENGUIN_FAMILY} for this build. */
  family: string;
  /** The members a consumer of that interface depends on. */
  [name: string]: string | readonly string[];
}

/**
 * Member names of `T`, checked by the compiler: a name `T` does not carry is an error
 * here, so a rename or a removal breaks the build at the declaration instead of drifting
 * into a descriptor that describes a shape nothing has. This is what keeps a hand-written
 * member set honest — the runtime check in {@link lacksMembers} verifies the live object,
 * and this verifies the list itself against the type it claims to describe.
 *
 * Names only: a changed SIGNATURE is out of reach of both checks, since the wire form is
 * strings. That is the documented limit of a structural descriptor carried across a
 * module boundary.
 */
export type MembersOf<T> = readonly (keyof T & string)[];

/** The family the interfaces this repo defines belong to. */
export const PENGUIN_FAMILY = "penguin";

/**
 * The interfaces the HMR LAYER publishes for a platform to claim: per `runtime:*`
 * capability, the members a claimer reaches for. The runtime registers this descriptor
 * and a bundle checks it — and the live objects behind it — against the copy compiled
 * into itself, so a mismatch declines the claim at boot instead of surfacing as a
 * TypeError inside a request or a sweep timer.
 *
 * `proxy` is a bare callable: an empty member set means "nothing beyond being there".
 */
interface HmrInterfaces extends Interfaces {
  family: string;
  config: MembersOf<ServerConfig>;
  db: MembersOf<DatabaseSync>;
  channels: MembersOf<ChannelHub>;
  proxy: MembersOf<ProxyControl>;
  hmr: MembersOf<HmrHost>;
  /** The older layers' desktop-mode service (see the list's own note): names, not this layer's type. */
  desktop: readonly string[];
}

export const HMR_INTERFACES: HmrInterfaces = {
  family: PENGUIN_FAMILY,
  // A config member added after runtimes shipped does NOT go in this list: naming it here
  // refuses every installed runtime that predates it, and a push can never replace the
  // runtime — only a reinstall can. Such a member is optional on ServerConfig and its
  // consumer defaults it when the runtime does not publish it: cliEntry, penguinGoOrigin,
  // modelscopeBridgeUrl.
  config: [
    "root",
    "host",
    "port",
    "dbPath",
    "webDist",
    "previewOrigin",
    "seedAdminPassword",
    "authSessionTtlMs",
    "authSessionRenewMs",
    "desktopToken",
    "portFile",
    "trustProxy",
  ],
  db: ["prepare", "exec", "close"],
  channels: ["get", "peek", "broadcast", "dispose", "setActivityProbe"],
  proxy: [],
  hmr: ["resources", "ensure", "resolveWebSource", "assetsDir", "dispose"],
  hmrControl: ["current", "upgrade", "endpoint"],
  // The replacement seam (Replacements): production publishes [], tests publish the nodes
  // they stand in for. Presence-only — a list has no members to verify.
  overrides: [],
  // `desktopToken` above and these four names describe the desktop-mode service layers before
  // the desktop link published at `platform.desktop`. Names only: this layer offers them so a
  // platform pushed before the link still passes the handshake (its object here is null, which
  // it reads as "no desktop"), and nothing holds the link's service to them. Remove at 1.0.
  desktop: ["onShutdownRequest", "requestShutdown", "verifyToken", "redeemLoginToken"],
};

export const HMR_INTERFACES_RESOURCE_ID = "platform.interfaces";

/** The member set an entry names, or [] when the entry is absent or is the family tag. */
function members(descriptor: Interfaces, name: string): readonly string[] | undefined {
  const entry = descriptor[name];
  return Array.isArray(entry) ? entry : undefined;
}

/**
 * The mismatch between what a side offers and what the claimer requires, or null when
 * every required interface is offered with at least the members named. Go semantics: the
 * offering side may carry more, never less. A different family short-circuits — the names
 * are not comparable at all.
 */
export function interfaceMismatch(
  offered: Interfaces | undefined,
  required: Interfaces,
): string | null {
  if (offered === undefined) return "no interface descriptor published";
  if (offered.family !== required.family) {
    return `family '${String(offered.family)}' != '${String(required.family)}'`;
  }
  for (const name of Object.keys(required)) {
    if (name === "family") continue;
    const need = members(required, name) ?? [];
    const have = members(offered, name);
    if (have === undefined) return `${name}: not offered`;
    const missing = need.filter((m) => !have.includes(m));
    if (missing.length > 0) return `${name}: missing ${missing.join(", ")}`;
  }
  return null;
}

/**
 * Whether a live object actually carries the members its interface names — the same check
 * boot() runs on an impl against its iface, applied to a claimed capability. This is what
 * a structural descriptor buys over a number: the declaration is verified, not trusted.
 */
export function lacksMembers(value: unknown, need: readonly string[]): string[] {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) {
    return [...need];
  }
  return need.filter((m) => (value as Record<string, unknown>)[m] === undefined);
}

// What the layer publishes for the platform to claim: the platform's state, kept by the process
// so a swap does not lose it. Ids are `platform.<name>`, the plugin-id shape.

export const HMR_CONFIG_RESOURCE_ID = "platform.config";
export const HMR_DB_RESOURCE_ID = "platform.db";
export const HMR_CHANNELS_RESOURCE_ID = "platform.channels";
export const HMR_PROXY_RESOURCE_ID = "platform.proxyControl";
export const HMR_HOST_RESOURCE_ID = "platform.host";
/** The frozen operations over the host (packages/hmr's main.ts): what the upgrade route drives. */
export const HMR_CONTROL_RESOURCE_ID = "platform.hmrControl";
/**
 * The desktop service as layers before the desktop link published it: non-null only in the
 * old desktop mode (a server forked by an older shell with PENGUIN_DESKTOP_TOKEN, its relay on
 * the utilityProcess port). This layer always registers null here, so a platform pushed before
 * the link reads "no desktop" and runs as the plain server it is; a platform pushed onto an
 * older layer falls back to it (claimHmrCapabilities). Remove with that fallback at 1.0.
 */
export const HMR_DESKTOP_RESOURCE_ID = "platform.desktop";
/**
 * The desktop service every server has: what a linked desktop shell pushed, and the commands
 * relayed to it over the desktop link (the setting library's desktop-link.ts). Claimed
 * optionally — a layer older than the link publishes none.
 */
export const HMR_DESKTOP_LINK_RESOURCE_ID = "platform.desktopLink";

/**
 * Process-scoped auth values (auth/runtime-state.ts), not an auth service. Claimed
 * optionally: a layer older than the holder gives the platform a fresh one, which costs one
 * reprint of the first-login link.
 */
export const HMR_AUTH_STATE_RESOURCE_ID = "platform.authState";
/** Test-only: the node Replacements bootAppDeps leaves for the platform boot to claim. */
export const HMR_OVERRIDES_RESOURCE_ID = "platform.overrides";

/**
 * The frames the desktop shell sent, unread, and a way to send one back. What a frame means —
 * which commands exist, what they are called, who may run one — is the platform's
 * (http/routes/command.ts). Parked because the shell announces itself once per wiring: a
 * platform holding the announcement in its own memory would lose it at the next push.
 */
export const HMR_SHELL_FRAMES_RESOURCE_ID = "platform.shellFrames";
export interface ShellFrames {
  /** The last `host-commands` frame, exactly as the shell sent it. Unparsed on purpose. */
  hostCommands: unknown;
  /** Sends one frame to the shell; null when this process has no shell port. */
  post: ((frame: unknown) => void) | null;
}
export function newShellFrames(): ShellFrames {
  return { hostCommands: null, post: null };
}

/**
 * Test-only: plugin entries a test stands up in process, unioned into the host the platform
 * builds from the closure. Its own id, not the host's: the closure is read from disk, so a
 * plugin that exists only as an object in a test has no specifier anyone could import.
 */
export const HMR_TEST_PLUGINS_RESOURCE_ID = "platform.pluginsInjected";

/**
 * The {@link Interfaces} descriptor each App leaves for its successor, naming the
 * live-object contracts it parks by ID-prefix group (`terminal` covers every `terminal:*`
 * entry). The NEXT App's create() compares it against its own compiled-in declaration and
 * integrates a group only at the SAME version and family, hard-stopping the rest (reverse
 * registration order) before it adopts anything. Riding the registry, not the kernel
 * iface, keeps the swap mechanism untouched and the policy itself hot-pushable.
 *
 * Not in any `<group>:` — disposeGroup never sweeps it: the declaration must outlive the App
 * that wrote it (its dispose effect does NOT release it) to inform the successor.
 */
export const RESOURCE_IFACES_RESOURCE_ID = "platform.resourceInterfaces";

/*
 * There is deliberately NO reverse-direction registry entry. The runtime already holds
 * the current App — it is `hmr.ensure()`'s instance — and everything it needs from the
 * business side is an in-process member on that instance's api (`business()`,
 * `shutdown()`, `drained()`) or a hook the App installs over a claimed capability
 * (ChannelHub.setActivityProbe). A "current App" pointer in
 * the registry was a duplicate of the host's own instance field, and the registry should
 * carry only what has no other channel: resources, capabilities, and the contract
 * declarations about them.
 */

/** Applies proxy settings to the RUNTIME's global dispatcher (see net/proxy.ts). */
export type ProxyControl = (settings: ProxySettings) => void;

/** Everything buildAppDeps needs, claimed in one place. */
export interface HmrCapabilities {
  config: ServerConfig;
  db: DatabaseSync;
  /** Process-scoped auth values; the AuthService itself is built per App (see buildAppDeps). */
  authState: AuthRuntimeState;
  channels: ChannelHub;
  proxyControl: ProxyControl;
  hmr: HmrHost;
  hmrControl: HmrControlApi;
  /**
   * The desktop service: always present on a layer with the desktop link; on an older layer
   * its desktop-mode service, or null outside that mode.
   */
  desktop: DesktopService | null;
  /** The host's port as state; null from a runtime that predates the holder. */
  shellFrames: ShellFrames | null;
  /** Nodes a test stands in for (see Replacements); [] outside tests. */
  replacements: Replacements;
}

/**
 * The outcome of asking the host what it is, decided entirely by what it published:
 *
 * - `claimed` — a descriptor of this family offering the full capability set, with every
 *   live object carrying the members the descriptor names.
 * - `bare` — a descriptor of this family offering NONE of the capabilities: the host's
 *   own declaration that there is no business runtime behind it (a bare kernel in
 *   tests). Terminals-only is legal there. The declaration rides the descriptor the
 *   handshake already reads — a host that offers nothing SAYS so, in the same document
 *   every host describes itself in, rather than through a side-channel marker.
 * - `refused` — everything else, with the reason: no descriptor (a runtime too old for
 *   the handshake), a different family, a partial offer, or a live object that does not
 *   carry what the descriptor promised. Booting a business platform over any of these
 *   would put a new frontend in front of an older runtime's own routes.
 */
export type HmrClaim =
  | { kind: "claimed"; caps: HmrCapabilities }
  | { kind: "bare" }
  | { kind: "refused"; reason: string };

export function claimHmrCapabilities(resources: Resources): HmrClaim {
  const offered = resources.claim<Interfaces>(HMR_INTERFACES_RESOURCE_ID);
  if (offered === undefined) {
    return { kind: "refused", reason: "no interface descriptor published" };
  }
  if (offered.family !== HMR_INTERFACES.family) {
    return {
      kind: "refused",
      reason: `family '${String(offered.family)}' != '${String(HMR_INTERFACES.family)}'`,
    };
  }
  // A family-matching descriptor that offers none of the required capabilities IS the
  // bare-kernel declaration; offering SOME of them is a broken runtime, refused below.
  const required = Object.keys(HMR_INTERFACES).filter((name) => name !== "family");
  if (required.every((name) => members(offered, name) === undefined)) {
    return { kind: "bare" };
  }
  const mismatch = interfaceMismatch(offered, HMR_INTERFACES);
  if (mismatch !== null) return { kind: "refused", reason: mismatch };
  const config = resources.claim<ServerConfig>(HMR_CONFIG_RESOURCE_ID);
  const db = resources.claim<DatabaseSync>(HMR_DB_RESOURCE_ID);
  const channels = resources.claim<ChannelHub>(HMR_CHANNELS_RESOURCE_ID);
  const proxyControl = resources.claim<ProxyControl>(HMR_PROXY_RESOURCE_ID);
  const hmr = resources.claim<HmrHost>(HMR_HOST_RESOURCE_ID);
  const hmrControl = resources.claim<HmrControlApi>(HMR_CONTROL_RESOURCE_ID);
  if (!config || !db || !channels || !proxyControl || !hmr || !hmrControl) {
    return { kind: "refused", reason: "a declared capability was not actually published" };
  }
  // The link's service when the layer has one; otherwise an older layer's desktop-mode service,
  // nullable by meaning, so both sit outside the all-present check.
  const linked = resources.claim<DesktopService>(HMR_DESKTOP_LINK_RESOURCE_ID) ?? null;
  const legacyDesktop = resources.claim<DesktopService | null>(HMR_DESKTOP_RESOURCE_ID) ?? null;
  const desktop = linked ?? legacyDesktop;
  // The slot's older occupant is the overrides bag ({}), not a list: a platform pushed onto
  // an older runtime reads that as "no replacements" rather than tripping over it.
  const claimedReplacements = resources.claim<unknown>(HMR_OVERRIDES_RESOURCE_ID);
  const replacements: Replacements = Array.isArray(claimedReplacements)
    ? (claimedReplacements as Replacements)
    : [];
  // Optional by design (see the resource's own note): an older runtime published no such
  // holder, and a fresh one is a correct, slightly forgetful substitute. A runtime older
  // than this platform may also publish a holder missing the fields added since; they are
  // filled IN PLACE, never by copying — the bag is shared with the runtime by identity, and
  // a copy would strand every write the App makes to it.
  const shellFrames = resources.claim<ShellFrames>(HMR_SHELL_FRAMES_RESOURCE_ID) ?? null;
  const authState =
    resources.claim<AuthRuntimeState>(HMR_AUTH_STATE_RESOURCE_ID) ?? newAuthRuntimeState();
  authState.firstLoginToken ??= null;
  authState.apiToken ??= null;
  // …then the objects themselves. A descriptor is a claim about what is there; this is
  // the part that checks it, so an honest-but-wrong runtime is caught here rather than at
  // the first call site. `desktop` is exempt when null — that is a value, not a shortfall — and
  // the descriptor's desktop members describe the older layers' desktop-mode service only, so the
  // link's service (which has no token to verify) is not held to them.
  const live: Array<[string, unknown]> = [
    ["config", config],
    ["db", db],
    ["channels", channels],
    ["proxy", proxyControl],
    ["hmr", hmr],
    ["hmrControl", hmrControl],
    ...(legacyDesktop === null || linked !== null
      ? []
      : ([["desktop", legacyDesktop]] as Array<[string, unknown]>)),
  ];
  for (const [name, value] of live) {
    const need = HMR_INTERFACES[name];
    if (!Array.isArray(need)) continue;
    const lacking = lacksMembers(value, need);
    if (lacking.length > 0) {
      return { kind: "refused", reason: `runtime ${name} lacks ${lacking.join(", ")}` };
    }
  }
  return {
    kind: "claimed",
    caps: {
      config,
      db,
      authState,
      channels,
      proxyControl,
      hmr,
      hmrControl,
      desktop,
      shellFrames,
      replacements,
    },
  };
}

/**
 * What the runtime publishes, as the tree sees it. The runtime registers live objects in
 * the resource registry; the platform claims them once and hands each to a node of its own
 * (RuntimeDb, RuntimeChannels, …) that provides it under an interface from the library's
 * port file, re-exported below. Every
 * other node reaches the runtime only through these — `@Use() db!: Db` — so what a bundle
 * needs from its host is written down and checked, not assumed.
 */

/**
 * The interface classes for the published capabilities are declared once in the library
 * package (`@prismshadow/penguin-library-http/host-ports`), so a domain library can name
 * the same handles without reaching into the server. This file imports and re-exports
 * them: the re-export keeps every server-side consumer's import site here, and the
 * Runtime* providers below are the compile-time proof that the claimed objects still
 * satisfy the published classes.
 */
export { Channels, Clock, Config, Db, HmrControl, Log, Paths, Proxy, ResourceGroups };

/** One SSE channel (the class in runtime/channel.ts satisfies this). */
export type ChannelApi = Pick<
  Channel,
  "publish" | "sendTo" | "subscribe" | "replayAfter" | "lastEventId"
>;

/** Compile-time proof the hub satisfies the library's Channels port, its structural
 * ChannelApi twin included. */
export type _ChannelsCheck = ChannelHub extends Channels ? true : never;

/** The hot-update host: the cross-generation resource registry and the current App. */
@Interface()
export abstract class Hmr {
  abstract resources: Resources;
  abstract ensure(): Promise<Opaque<"PlatformInstance", Awaited<ReturnType<HmrHost["ensure"]>>>>;
  abstract resolveWebSource(): Opaque<
    "WebSource",
    NonNullable<ReturnType<HmrHost["resolveWebSource"]>>
  > | null;
  abstract assetsDir(): string | null;
  abstract dispose(): void;
}
export type _HmrCheck = HmrHost extends Hmr ? true : never;

export type DesktopApi = Pick<
  DesktopService,
  | "onShutdownRequest"
  | "requestShutdown"
  | "getUpdateStatus"
  | "setUpdateStatus"
  | "onUpdateCommand"
  | "requestUpdateCommand"
  | "getTrayStatus"
  | "setTrayStatus"
  | "onTrayCommand"
  | "requestTrayCommand"
  | "onFolderAccessRequest"
  | "requestFolderAccess"
  | "onPrivacySettingsCommand"
  | "requestPrivacySettings"
  | "onOpenWindowCommand"
  | "requestOpenWindow"
>;

/**
 * The desktop service: what a linked desktop shell pushed and the commands relayed to it. Null
 * only on a layer older than the desktop link outside its desktop mode.
 */
@Interface()
export abstract class Desktop {
  abstract current(): DesktopApi | null;
  /** The host's message port as state: the last frame in, a way to send one out. */
  abstract shell(): ShellFrames;
}

/** Runtime-owned bootstrap authentication state (first-login token and password-reset lock). */
@Interface()
export abstract class AuthState {
  /** The first-login link this boot printed, or null before one was minted. */
  abstract firstLoginToken: string | null;
  /**
   * This boot's local API token (auth/api-token.ts), installed by the startup assembly.
   * Null in constructions that never minted one — they simply never authenticate a Bearer
   * header.
   */
  abstract apiToken: string | null;
}

/**
 * A replacement for one node of the tree: the class the platform would build, and the
 * instance to boot in its place. Tests publish these (bootAppDeps) for the platform to
 * claim; production publishes none. A replacement is checked exactly like the node it
 * stands in for — the table says what the class provides, the instance has to have it.
 */
export type Replacements = ReadonlyArray<readonly [ModuleClass, object]>;

/**
 * The claimed capabilities enter the tree one node each, so a consumer names the one it
 * needs and nothing else. They are the only classes with constructor arguments; the
 * platform pre-builds their instances (platform.ts) from the claim, which is the one
 * place the registry is read.
 */
@Module()
export class RuntimeConfig {
  @Provide() config!: Config;
  constructor(private readonly caps: HmrCapabilities) {}
  setup() {
    this.config = this.caps.config;
  }
}
@Module()
export class RuntimeDb {
  @Provide() db!: Db;
  constructor(private readonly caps: HmrCapabilities) {}
  setup() {
    this.db = this.caps.db;
  }
}
@Module()
export class RuntimeChannels {
  @Provide() channels!: Channels;
  constructor(private readonly caps: HmrCapabilities) {}
  setup() {
    this.channels = this.caps.channels;
  }
}
@Module()
export class RuntimeProxy {
  @Provide() proxy!: Proxy;
  constructor(private readonly caps: HmrCapabilities) {}
  setup() {
    this.proxy = { apply: this.caps.proxyControl };
  }
}
@Module()
export class RuntimeHmr {
  @Provide() hmr!: Hmr;
  constructor(private readonly caps: HmrCapabilities) {}
  setup() {
    this.hmr = this.caps.hmr;
  }
}
@Module()
export class RuntimeHmrControl {
  @Provide() hmrControl!: HmrControl;
  constructor(private readonly caps: HmrCapabilities) {}
  setup() {
    this.hmrControl = this.caps.hmrControl;
  }
}

/**
 * The App re-assembling itself from the same bundle — how a plugin change applies without
 * a process restart. The PLATFORM's own, above the seam: it re-boots its inner tree with
 * the kernel's upgrade, and the runtime holds the same outer instance throughout (see
 * hmr/platform.ts). Nothing here is a runtime capability, so it works on every runtime.
 */
/**
 * A configuration change that a re-assembly applies: written just before the new tree
 * boots, in the same queue as every other re-assembly (so two edits of one file never
 * interleave), and undone before the previous tree is restored when that boot fails — the
 * restore boot reads the same configuration, and a change that broke the tree once would
 * break it again.
 */
export interface ReassemblyChange {
  write(): Promise<void>;
  undo(): Promise<void>;
}
/** Triggers in-process App tree re-assembly when the active plugin set changes. */
@Interface()
export abstract class Reassembly {
  /** Whether the re-assembled tree is the one now running; false when its boot failed and the previous one was restored. */
  abstract reassemble(change?: ReassemblyChange): Promise<boolean>;
}
@Module()
export class AppReassembly {
  @Provide() reassembly!: Reassembly;
  constructor(private readonly run: (change?: ReassemblyChange) => Promise<boolean>) {}
  setup() {
    this.reassembly = { reassemble: this.run };
  }
}
@Module()
export class RuntimeDesktop {
  @Provide() desktop!: Desktop;
  constructor(private readonly caps: HmrCapabilities) {}
  setup() {
    const { desktop, shellFrames } = this.caps;
    // A runtime older than `platform.shellFrames` published no holder. Its service parsed
    // the host's frame itself and kept the result, so the same facts are read back out of it
    // — the shim for that runtime is HERE, in the pushable half, where it can be deleted
    // when no such runtime is left.
    const legacy = (): ShellFrames => ({
      hostCommands: {
        type: "host-commands",
        commands: (desktop as DesktopService | null)?.getCommands?.() ?? [],
      },
      post: (frame) => {
        const ask = frame as { type?: string; command?: string };
        if (ask.type === "host-command" && typeof ask.command === "string") {
          (desktop as DesktopService | null)?.requestCommand?.(ask.command);
        }
      },
    });
    this.desktop = { current: () => desktop, shell: () => shellFrames ?? legacy() };
  }
}
@Module()
export class RuntimeAuthState {
  @Provide() authState!: AuthState;
  constructor(private readonly caps: HmrCapabilities) {}
  setup() {
    this.authState = this.caps.authState;
  }
}
@Module()
export class RuntimeResourceGroups {
  @Provide() resourceGroups!: ResourceGroups;
  constructor(private readonly adoptable: (group: string) => boolean) {}
  setup() {
    this.resourceGroups = { adoptable: this.adoptable };
  }
}

/** The process log; a test replaces it with a sink. */
@Component()
export class ConsoleLog implements Log {
  line(text: string): void {
    console.log(text);
  }
}

/** Wall-clock time; a test replaces it with a frozen one. */
@Component()
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

/** The data root, read off the config. */
@Component()
export class ConfigPaths implements Paths {
  @Use() private readonly config!: Config;
  get root(): string {
    return this.config.root;
  }
}
