/**
 * HmrHost: the runtime side of the stop-the-world hot-update protocol.
 *
 * HMR LAYER — MECHANISM ONLY. Nothing here may encode what the product
 * does; policy belongs in the platform, which ships by HTTP push in seconds
 * while every line in this file costs a rebuild and a redeploy of every
 * installation. Before adding anything, read ./README.md — in particular the
 * "fix where the code is" trap, which is how this rule usually gets broken.
 *
 * The host owns everything that must survive a platform swap: the resource
 * registry (live processes + their output buffers), the operation queue the
 * HTTP layer gates on, and the committed on-disk state.
 *
 * Freeze semantics: requests arriving during a swap are ENQUEUED, not
 * rejected — the HTTP layer awaits waitIdle() and proceeds once the swap
 * completes, so a client never observes the stop-the-world window (it only
 * sees latency). Concurrent upgrade requests serialize on the same queue.
 *
 * ONE atomic push, THREE independent artifacts: platform code, the CLI's
 * command implementations, and the web dist are three separately compiled
 * single-file products — there is no physical bundle that carries more than
 * one of them — but they always move together in ONE request to POST
 * /api/hmr/upgrade and land as ONE atomic version. The pushed `platform` and
 * `cli` fields are each inline ESM source (delivered as bytes over HTTP —
 * never a server-side path a remote client could not produce): `platform`
 * must export `hotPlatform` (this runtime's business unit, imported and
 * booted here); `cli` is never imported or executed by this process at all —
 * it is only content-addressed into the store, for packages/cli's own thin
 * loader to dynamically import later (see hmr/manifest.ts's
 * resolveCliBundlePath). The web dist rides along in the same request as a
 * { relPath: base64 } manifest. There is no way to update platform, cli, or
 * web independently: doUpgradeAll only commits after the platform boots
 * successfully AND the web manifest validates — a failure in either leaves
 * the previous committed version untouched.
 *
 * Web dist pushes are held in memory (a relPath → bytes map), not written to
 * disk file-by-file: a dist can be hundreds of small files, and syncing each
 * one separately serializes on the destination filesystem's per-file
 * overhead (observed as low as ~100KB/s writing 300 small files to a
 * Windows/Defender-scanned disk). The pushed bytes are persisted as ONE
 * artifact instead (see persistVersion).
 *
 * Persistence: artifacts are content-addressed under hmr/store/ (platform and
 * cli each get their own subtree, since they are no longer the same file) and
 * the whole version (platform + cli + web pointers) is promoted by ONE atomic
 * rename of hmr/harness.json — committed only AFTER the live in-memory boot
 * AND web install both succeeded, so a restart can never resume a version
 * that failed to take effect. A restart resumes harness.json as one unit (see
 * restore()): any failure — of any one of the three pieces, including a `cli`
 * pointer whose file is missing — warns and falls back to the packaged
 * default entirely (never a platform/web mismatch, never a brick). The store
 * keeps at most STORE_KEEP versions (current + one rollback) per artifact.
 *
 * CODE persists; STATE does not. Only platform code, the CLI bundle, and the web
 * dist are written to disk — never the parked context document a swap produces.
 * A restart therefore always resumes the pushed CODE, but boots it against a
 * FRESH initial context (bundle.context — see PlatformBundle below), not
 * whatever state was live when the process last exited. This is deliberate: the
 * live resources a parked doc's handles would reference (child processes, etc.)
 * die with the process anyway, so a restored doc could only ever resume as
 * "handles that fail to reclaim, nodes stuck degraded" — worse than a clean
 * boot. State DOES survive a hot swap (park → migrate → boot, entirely
 * in-memory, see kernel/upgrade.ts) — it just never survives a process restart.
 *
 * Reload is strictly request-driven: nothing watches, nothing auto-triggers.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { pathToFileURL } from "node:url";
import type {
  Instance,
  Json,
  AnyIface,
  AnyImpl,
  Park,
  Resources,
} from "@prismshadow/penguin-core/kernel";
import { boot, initialDoc, upgrade } from "@prismshadow/penguin-core/kernel";
import { HotResources } from "./resources.js";
import type { Manifest } from "./manifest.js";
import { MATERIALIZED } from "./manifest.js";

/**
 * The contract every platform bundle must satisfy — packaged or pushed. `context` is the
 * initial context a fresh boot creates the tree with (see initialDoc): the runtime never
 * hardcodes a business value of its own, so this is where a business platform's own
 * starting state belongs (the server's hmr/platform.ts calls its own `packagedPlatform`).
 */
export interface PlatformBundle {
  id: string;
  iface: AnyIface;
  impl: AnyImpl;
  context: Json;
}

/** Optional provenance recorded with a pushed version (never executed here). */
export interface GitSource {
  repo: string;
  revision: string;
}

/**
 * Files a push needs on DISK rather than in memory. The web dist is only ever served as
 * bytes, so it stays in RAM; an asset is something the platform hands to the OS — a
 * native `.node` whose loader resolves it by path, a helper binary it execs — and a
 * bundle cannot carry those: it is imported from the data root, where neither a relative
 * `build/Release/pty.node` nor a bare specifier resolves (verified: node-pty's binding
 * fails to load from a bundle placed outside the server's own module graph).
 */
export interface UpgradeAssets {
  /** relPath → base64 content. */
  files: Record<string, string>;
  /** relPaths that must land executable (a helper binary the platform spawns). */
  exec?: string[];
}

/**
 * One atomic push: the platform bundle and the cli bundle (each inline ESM source,
 * independent single-file artifacts) plus the web dist as a { relPath: base64 }
 * manifest. All three travel in the SAME request — there is no partial-target
 * upgrade.
 */
/** One materialized assets directory's own record of what it was built from. */
interface AssetsRecord {
  /** relPath → sha256, the same map the pusher named (or the one derived from inline files). */
  files: Record<string, string>;
}
const ASSETS_RECORD = ".manifest.json";

/** Verified runtime + host tarball SRI SHA-512 integrities of a manifest-installed Host. */
export interface ResidentIdentity {
  readonly runtime: string;
  readonly host: string;
}

/** Resource registry key where HmrHost publishes its verified startup resident identity. */
export const HMR_RESIDENT_RESOURCE_ID = "hmr.resident";

/** Reads the verified startup resident identity published by HmrHost, or null when unverified. */
export function residentIdentityOf(resources: Resources): ResidentIdentity | null {
  return resources.claim<ResidentIdentity>(HMR_RESIDENT_RESOURCE_ID) ?? null;
}

/** Thrown when a manifest hot upgrade does not match the running Host's resident identity. */
export class ResidentAdmissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResidentAdmissionError";
  }
}

export interface UpgradeAllTarget {
  platform: string;
  cli: string;
  web: Record<string, string>;
  assets?: UpgradeAssets;
  source?: GitSource;
  /** Required resident runtime + host integrities for manifest hot upgrades. */
  resident?: ResidentIdentity;
}

/** Local generation activation request: names only a prepared generation id inside `<root>/hmr/store/generations/`. */
export interface ActivateGenerationTarget {
  readonly generation: string;
  readonly resident: ResidentIdentity;
}

/** Resolved, store-confined absolute paths backing a Manifest or prepared generation. */
interface ResolvedManifest {
  manifest: Manifest;
  platformPath: string;
  cliPath: string;
  webPath: string;
  assetsDir: string | null;
  appPluginsDir: string | null;
}

interface PreloadedRelease {
  bundle: PlatformBundle;
  webMem: Map<string, Buffer>;
  webRev: string;
}

export type UpgradeOutcome =
  | {
      status: "ok";
      mode: "silent" | "migrated";
      impl: string;
      source: GitSource | null;
      web: { rev: string };
      /**
       * Whether persistVersion's disk commit succeeded. The live swap always applies
       * on `status: "ok"` regardless (see the module doc: "never brick"); when this is
       * false the new version is running but NOT durable — a restart would resume the
       * previously committed version instead. Callers (routes.ts, scripts/deploy.mjs)
       * surface this so a filesystem failure during persistence is visible rather than
       * indistinguishable from a fully-durable push.
       */
      persisted: boolean;
      /** True when the target local generation was already live in memory (no runtime swap occurred). */
      unchanged?: boolean;
    }
  | { status: "blocked"; dropped: string[]; missing: string[]; invalid: string[] };

/**
 * How many versions of each artifact (platform bundle / cli bundle / web dist / assets
 * dir, each independently) the store keeps by recency — a rollback copy behind the newest.
 * The version harness.json references is kept on top of these, so a store holds three
 * entries whenever the committed version is not among the two most recently written.
 */
const STORE_KEEP = 2;

export class HmrHost<Api extends Park = Park> {
  readonly resources = new HotResources();

  private instance: Instance<Api> | null = null;
  /**
   * The bundle behind the RUNNING instance, held as the loaded object rather than a
   * pointer to re-read: it is what boot-failure recovery re-boots (see recoverPrevious).
   * A bundle's `id` cannot stand in for this — the packaged export IS what a push
   * delivers (the server's hmr/entry.ts re-exports its packaged platform as `hotPlatform`), so every
   * pushed bundle carries the packaged id and comparing ids cannot tell a pushed version
   * from the compiled-in default. Nor can the manifest: a push whose disk commit failed
   * (`persisted: false`) is running a version harness.json does not name.
   */
  private current: PlatformBundle;
  /** Current version's materialized native assets dir (see assetsDir()). */
  private assets: string | null = null;
  /** Current version's generation-owned flat `app-plugins/` dir (see appPluginsDir()). */
  private appPlugins: string | null = null;
  /** In-memory id of the currently running local generation (never inferred from disk). */
  private activeGeneration: string | null = null;
  /** Resolved path of the currently running platform bundle, for zero-cost reuse when unchanged. */
  private activePlatformPath: string | null = null;
  /** Resolved path of the currently running web archive, for zero-cost reuse when unchanged. */
  private activeWebPath: string | null = null;
  /** Short web revision digest of the currently running version. */
  private activeWebRev: string | null = null;
  private readonly hmrDir: string;
  private readonly storeDir: string;
  private readonly manifestPath: string;
  private readonly residentIdentity: ResidentIdentity | null;
  /**
   * Single-flight guard for the first boot (see ensure()): every concurrent caller before the
   * first successful boot awaits the SAME promise, so restore() and the packaged-default
   * fallback can never run twice and race each other into assigning `this.instance` (a double
   * boot, or a restored version clobbered by a concurrently-booted packaged default).
   */
  private initPromise: Promise<Instance<Api>> | null = null;
  /** The freeze, as a queue: everything the HTTP layer gates on chains here. */
  private opQueue: Promise<unknown> = Promise.resolve();

  /**
   * `packaged` is the bundle compiled INTO the program — the starting state, and the
   * fallback a failed restore lands on. Passed in rather than imported: this package is the
   * mechanism, and it must not know what a platform is or what this product's default one
   * contains. The server hands it its own (hmr/platform.ts's `packagedPlatform`).
   */
  constructor(
    private readonly root: string,
    private readonly packaged: PlatformBundle,
    residentIdentity: ResidentIdentity | null = null,
  ) {
    this.current = packaged;
    this.hmrDir = path.join(root, "hmr");
    this.storeDir = path.join(this.hmrDir, "store");
    this.manifestPath = path.join(this.hmrDir, "harness.json");
    this.residentIdentity =
      residentIdentity !== null &&
      isResidentIntegrity(residentIdentity.runtime) &&
      isResidentIntegrity(residentIdentity.host)
        ? { runtime: residentIdentity.runtime, host: residentIdentity.host }
        : null;
    if (this.residentIdentity !== null) {
      this.resources.register(HMR_RESIDENT_RESOURCE_ID, this.residentIdentity);
    }
  }

  private warn(msg: string): void {
    process.stderr.write(`[hmr] ${msg}\n`);
  }

  /** The running version's id — derived from the running bundle, never tracked alongside it. */
  currentImplId(): string {
    return this.current.id;
  }

  /**
   * The request gate: resolves once no swap is in flight. Requests arriving
   * during an upgrade wait here — they observe latency, never an error.
   */
  waitIdle(): Promise<void> {
    return this.opQueue.then(
      () => undefined,
      () => undefined,
    );
  }

  /**
   * Lazy first boot. Resumes the last committed version (platform + cli + web)
   * from disk when present; otherwise boots the packaged platform v1 with a
   * fresh document. Concurrent callers before the first boot completes share one
   * in-flight promise (see `initPromise`) rather than each racing their own
   * restore()/packaged-boot.
   */
  ensure(): Promise<Instance<Api>> {
    if (this.instance !== null) return Promise.resolve(this.instance);
    this.initPromise ??= this.initialize();
    return this.initPromise;
  }

  /** Runs exactly once per process (guarded by `initPromise` in ensure()). */
  private async initialize(): Promise<Instance<Api>> {
    try {
      await this.restore();
      if (this.instance === null) {
        const bundle = this.packaged;
        this.instance = (await boot(
          bundle.impl,
          bundle.iface,
          initialDoc(bundle.iface, bundle.context),
          this.resources,
        )) as Instance<Api>;
        this.current = bundle;
      }
      return this.instance;
    } catch (err) {
      // A failed init must not permanently strand ensure(): clear the guard so the next
      // caller gets a fresh attempt instead of the same rejection forever.
      this.initPromise = null;
      throw err;
    }
  }

  /**
   * Resume from harness.json, as ONE unit: the platform bundle, the cli bundle's own
   * existence, and the web artifact are all read and validated BEFORE anything is
   * committed to `this.instance` / `this.webMem` — so a failure partway through (a
   * pruned bundle, a missing web artifact, a missing cli artifact) never leaves
   * platform and web resumed from different versions. The cli bundle is never
   * imported here (this process never runs it — only packages/cli's own loader
   * does); its file just has to exist, so a restore can never leave `cli.bundle`
   * pointing at nothing. Any failure is non-fatal: it warns and leaves the runtime
   * to boot the packaged default — a bad persisted version must never brick the
   * runtime. Only ever called once (from initialize(), itself single-flighted by
   * ensure()'s `initPromise`).
   *
   * Boots the restored bundle against its OWN fresh initial context (bundle.context),
   * not a resumed state — state is never written to disk (see the module doc), so a
   * restart always resumes the pushed CODE with a clean slate, never last run's doc.
   */
  private async restore(): Promise<void> {
    let raw: string;
    try {
      raw = await fsp.readFile(this.manifestPath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        this.warn(`harness.json could not be read (${errMsg(err)}); booting the packaged platform`);
      }
      return;
    }
    let manifest: Manifest;
    try {
      manifest = JSON.parse(raw) as Manifest;
    } catch (err) {
      this.warn(
        `harness.json is not readable JSON (${errMsg(err)}); booting the packaged platform. ` +
          `The committed version stays on disk but cannot be resumed until a push rewrites the record.`,
      );
      return;
    }
    if (manifest.platform === undefined && manifest.web === undefined) {
      return; // nothing committed yet
    }
    const previousAssets = this.assets;
    const previousAppPlugins = this.appPlugins;
    try {
      const resolved = await this.resolveManifestTargets(manifest);
      const loaded = await this.loadReleaseArtifacts(resolved);
      // Republished right before boot, same ordering as an upgrade: a resumed platform loads its
      // native modules out of the assets the version was committed with, and any failure below
      // reverts the pointer so the packaged fallback never inherits rejected assets.
      if (resolved.assetsDir !== null) this.publishAssets(resolved.assetsDir);
      this.publishAppPlugins(resolved.appPluginsDir);
      // Everything validated: commit together. boot() runs last so a boot failure
      // leaves nothing partially applied either.
      const instance = (await boot(
        loaded.bundle.impl,
        loaded.bundle.iface,
        initialDoc(loaded.bundle.iface, loaded.bundle.context),
        this.resources,
      )) as Instance<Api>;
      this.instance = instance;
      this.current = loaded.bundle;
      this.webMem = loaded.webMem;
      this.activeGeneration = isGenerationId(manifest.generation) ? manifest.generation : null;
      this.activePlatformPath = resolved.platformPath;
      this.activeWebPath = resolved.webPath;
      this.activeWebRev = loaded.webRev;
    } catch (err) {
      this.publishAssets(previousAssets);
      this.publishAppPlugins(previousAppPlugins);
      this.warn(
        `persisted version failed to restore (platform+cli+web are committed as one unit); ` +
          `using the packaged default: ${errMsg(err)}`,
      );
    }
  }

  /** Strictly request-driven; serialized on the op queue (never auto-triggered). */
  upgradeAll(
    target: UpgradeAllTarget,
    admit?: (instance: Instance<Api>) => Promise<string | null> | string | null,
  ): Promise<UpgradeOutcome> {
    const run = this.opQueue.then(() => this.doUpgradeAll(target, admit));
    // The queue must survive a failed upgrade: swallow for chaining only.
    this.opQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private assertResident(resident: ResidentIdentity): void {
    if (this.residentIdentity === null) {
      throw new ResidentAdmissionError(
        "manifest upgrade refused: running server has no verified resident runtime/host identity (cold install required)",
      );
    }
    if (
      this.residentIdentity.runtime !== resident.runtime ||
      this.residentIdentity.host !== resident.host
    ) {
      throw new ResidentAdmissionError(
        "manifest upgrade refused: resident runtime/host identity does not match target manifest (cold install required)",
      );
    }
  }

  /**
   * Activates a verified immutable local generation prepared by bootstrap under
   * `<root>/hmr/store/generations/<id>/`. Descriptor validation and any required web decoding
   * or ESM bundle loading run once BEFORE entering `opQueue` so ordinary HTTP requests do not
   * pause during preparation, and the exact validated snapshot enters the single swap lifecycle.
   */
  async activateGeneration(
    target: ActivateGenerationTarget,
    admit?: (instance: Instance<Api>) => Promise<string | null> | string | null,
  ): Promise<UpgradeOutcome> {
    this.assertResident(target.resident);
    if (!isGenerationId(target.generation)) {
      throw new Error("generation must be a lowercase hex id (16-64 chars)");
    }
    const prepared = await this.readPreparedGeneration(target.generation, target.resident);
    let preloaded: PreloadedRelease | null = null;
    if (this.instance === null || this.activeGeneration !== target.generation) {
      preloaded = await this.loadReleaseArtifacts(prepared);
    }
    const run = this.opQueue.then(() =>
      this.doActivateGeneration(target, prepared, preloaded, admit),
    );
    this.opQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async loadReleaseArtifacts(resolved: ResolvedManifest): Promise<PreloadedRelease> {
    let webMem: Map<string, Buffer>;
    let webRev: string;
    if (
      this.activeWebPath === resolved.webPath &&
      this.webMem !== null &&
      this.activeWebRev !== null
    ) {
      webMem = this.webMem;
      webRev = this.activeWebRev;
    } else {
      const gz = await fsp.readFile(resolved.webPath);
      webMem = filesMapFromGzip(gz);
      // Same floor as doUpgradeAll: a web version without index.html must never be committed.
      if (!webMem.has("index.html")) {
        throw new Error(
          `web dist '${resolved.manifest.web?.manifest ?? resolved.webPath}' has no index.html`,
        );
      }
      webRev = sha256(gz).slice(0, 12);
    }
    const bundle =
      this.activePlatformPath === resolved.platformPath
        ? this.current
        : await this.importBundleFile(resolved.platformPath);
    return { bundle, webMem, webRev };
  }

  private async doActivateGeneration(
    target: ActivateGenerationTarget,
    prepared: ResolvedManifest,
    preloaded: PreloadedRelease | null,
    admit?: (instance: Instance<Api>) => Promise<string | null> | string | null,
  ): Promise<UpgradeOutcome> {
    this.assertResident(target.resident);
    const current = await this.ensure();

    // True live no-op: compares strictly against this process's in-memory activeGeneration,
    // never against disk harness.json, so a disk-vs-live mismatch always activates while an
    // already-live generation never instantiates another runtime.
    if (this.activeGeneration === target.generation) {
      const persisted = await this.ensureGenerationCommitted(prepared.manifest);
      return {
        status: "ok",
        mode: "silent",
        impl: this.current.id,
        source: prepared.manifest.source ?? null,
        web: { rev: this.activeWebRev ?? sha1(prepared.manifest.web?.manifest ?? "").slice(0, 12) },
        persisted,
        unchanged: true,
      };
    }

    const loaded = preloaded ?? (await this.loadReleaseArtifacts(prepared));
    return this.swapRelease({
      current,
      bundle: loaded.bundle,
      webMem: loaded.webMem,
      webRev: loaded.webRev,
      platformPath: prepared.platformPath,
      webPath: prepared.webPath,
      assetsDir: prepared.assetsDir,
      appPluginsDir: prepared.appPluginsDir,
      generation: target.generation,
      source: prepared.manifest.source ?? null,
      admit,
      persist: () => this.commitGenerationManifest(prepared.manifest),
    });
  }

  private async ensureGenerationCommitted(manifest: Manifest): Promise<boolean> {
    try {
      const raw = await fsp.readFile(this.manifestPath, "utf8");
      const cur = JSON.parse(raw) as Manifest;
      if (
        cur.generation === manifest.generation &&
        cur.platform?.bundle === manifest.platform?.bundle &&
        cur.cli?.bundle === manifest.cli?.bundle &&
        cur.web?.manifest === manifest.web?.manifest &&
        (cur.assets?.dir ?? null) === (manifest.assets?.dir ?? null) &&
        (cur.appPlugins?.dir ?? null) === (manifest.appPlugins?.dir ?? null)
      ) {
        return true;
      }
    } catch {
      // Missing or unreadable harness.json: commit the live generation below.
    }
    return this.commitGenerationManifest(manifest);
  }

  private async commitGenerationManifest(manifest: Manifest): Promise<boolean> {
    try {
      await this.commitManifest(() => ({
        ...manifest,
        pushedAt: new Date().toISOString(),
      }));
      return true;
    } catch (err) {
      this.warn(`update not persisted (filesystem unavailable?): ${errMsg(err)}`);
      return false;
    }
  }

  private async readPreparedGeneration(
    generationId: string,
    resident: ResidentIdentity,
  ): Promise<ResolvedManifest> {
    const genRel = `store/generations/${generationId}/generation.json`;
    const genPath = await this.resolveStorePath(genRel, "file", "generation.json");
    let raw: unknown;
    try {
      raw = JSON.parse(await fsp.readFile(genPath, "utf8"));
    } catch (err) {
      throw new Error(`prepared generation ${generationId} is not readable: ${errMsg(err)}`);
    }
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error(`prepared generation ${generationId} has invalid descriptor`);
    }
    const rec = raw as Record<string, unknown>;
    if (rec.schemaVersion !== 1 || rec.id !== generationId) {
      throw new Error(`prepared generation ${generationId} descriptor mismatch`);
    }
    const recRes = rec.resident as Record<string, unknown> | undefined;
    if (
      typeof recRes !== "object" ||
      recRes === null ||
      recRes.runtime !== resident.runtime ||
      recRes.host !== resident.host
    ) {
      throw new ResidentAdmissionError(
        "prepared generation resident identity does not match activation request",
      );
    }
    const src = rec.source as { repo?: unknown; revision?: unknown } | undefined;
    const source =
      typeof src?.repo === "string" &&
      src.repo.length > 0 &&
      typeof src?.revision === "string" &&
      src.revision.length > 0
        ? { repo: src.repo, revision: src.revision }
        : undefined;
    const candidate: Manifest = {
      platform: rec.platform as Manifest["platform"],
      cli: rec.cli as Manifest["cli"],
      web: rec.web as Manifest["web"],
      ...(rec.assets !== undefined ? { assets: rec.assets as Manifest["assets"] } : {}),
      ...(rec.appPlugins !== undefined
        ? { appPlugins: rec.appPlugins as Manifest["appPlugins"] }
        : {}),
      generation: generationId,
      ...(source !== undefined ? { source } : {}),
    };
    return this.resolveManifestTargets(candidate, generationId);
  }

  /**
   * Single manifest-pointer resolver shared by `restore()` and `activateGeneration()`:
   * validates that every required bundle/dir pointer is a regular non-symlink entry under
   * `<root>/hmr/store/` and returns a clean Manifest alongside resolved absolute paths.
   */
  private async resolveManifestTargets(
    manifest: Manifest,
    expectedGenId?: string,
  ): Promise<ResolvedManifest> {
    const platformBundle = manifest.platform?.bundle;
    const cliBundle = manifest.cli?.bundle;
    const webManifest = manifest.web?.manifest;
    if (typeof platformBundle !== "string") {
      throw new Error("manifest has no `platform.bundle` entry");
    }
    if (typeof cliBundle !== "string") {
      throw new Error("manifest has no `cli.bundle` entry");
    }
    if (typeof webManifest !== "string") {
      throw new Error("manifest has no `web.manifest` entry");
    }
    const platformPath = await this.resolveStorePath(platformBundle, "file", "platform.bundle");
    const cliPath = await this.resolveStorePath(cliBundle, "file", "cli.bundle");
    const webPath = await this.resolveStorePath(webManifest, "file", "web.manifest");

    let assetsDir: string | null = null;
    let assetsRel: string | undefined;
    if (manifest.assets !== undefined) {
      if (typeof manifest.assets?.dir !== "string") {
        throw new Error("manifest has invalid `assets.dir` entry");
      }
      assetsRel = manifest.assets.dir;
      assetsDir = await this.resolveStorePath(assetsRel, "dir", "assets.dir");
    }

    let appPluginsDir: string | null = null;
    let appPluginsRel: string | undefined;
    if (manifest.appPlugins !== undefined) {
      if (typeof manifest.appPlugins?.dir !== "string") {
        throw new Error("manifest has invalid `appPlugins.dir` entry");
      }
      appPluginsRel = manifest.appPlugins.dir;
      if (expectedGenId !== undefined) {
        const expectedRel = `store/generations/${expectedGenId}/app-plugins`;
        if (appPluginsRel !== expectedRel) {
          throw new Error(
            `prepared generation ${expectedGenId} appPlugins.dir must stay inside its generation`,
          );
        }
      }
      appPluginsDir = await this.resolveStorePath(appPluginsRel, "dir", "appPlugins.dir");
      if (expectedGenId !== undefined) {
        await this.resolveStorePath(
          `${appPluginsRel}/package.json`,
          "file",
          "appPlugins/package.json",
        );
      }
    }

    const cleanManifest: Manifest = {
      platform: { bundle: platformBundle },
      cli: { bundle: cliBundle },
      web: { manifest: webManifest },
      ...(assetsRel !== undefined ? { assets: { dir: assetsRel } } : {}),
      ...(appPluginsRel !== undefined ? { appPlugins: { dir: appPluginsRel } } : {}),
      ...(isGenerationId(manifest.generation) ? { generation: manifest.generation } : {}),
      ...(manifest.source !== undefined ? { source: manifest.source } : {}),
    };
    return {
      manifest: cleanManifest,
      platformPath,
      cliPath,
      webPath,
      assetsDir,
      appPluginsDir,
    };
  }

  /** Resolves a `store/...` pointer strictly inside `<root>/hmr/store/` with zero symlinks. */
  private async resolveStorePath(
    rel: string,
    kind: "file" | "dir",
    field: string,
  ): Promise<string> {
    if (!rel.startsWith("store/") || rel.includes("\\") || rel.includes("\0")) {
      throw new Error(`unsafe ${field} pointer: ${rel}`);
    }
    const parts = rel.split("/");
    if (parts.length < 2 || parts.some((seg) => seg === "" || seg === "." || seg === "..")) {
      throw new Error(`unsafe ${field} pointer: ${rel}`);
    }
    let cur = path.resolve(this.hmrDir);
    for (let i = 0; i < parts.length; i += 1) {
      cur = path.join(cur, parts[i]!);
      let st: fs.Stats;
      try {
        st = await fsp.lstat(cur);
      } catch {
        throw new Error(`${field} '${rel}' does not exist`);
      }
      if (st.isSymbolicLink()) {
        throw new Error(`symlinked ${field} path is not permitted: ${rel}`);
      }
      const isLeaf = i === parts.length - 1;
      if (isLeaf ? (kind === "file" ? !st.isFile() : !st.isDirectory()) : !st.isDirectory()) {
        throw new Error(`${field} '${rel}' has unexpected file type`);
      }
    }
    return cur;
  }

  /**
   * Single swap lifecycle shared by local generation activation (`doActivateGeneration`) and
   * remote developer push (`doUpgradeAll`): publishes asset/app-plugin roots before boot, runs
   * atomic `upgrade()`, reverts pointers and recovers the previous platform on failure/block,
   * updates live in-memory state, and runs the caller's persistence hook.
   */
  private async swapRelease(opts: {
    current: Instance<Api>;
    bundle: PlatformBundle;
    webMem: Map<string, Buffer>;
    webRev: string;
    platformPath: string;
    webPath: string | null;
    assetsDir: string | null;
    appPluginsDir: string | null;
    generation: string | null;
    source: GitSource | null;
    admit?: (instance: Instance<Api>) => Promise<string | null> | string | null;
    persist: () => Promise<boolean>;
  }): Promise<UpgradeOutcome> {
    // Assets and app-plugins land BEFORE boot: the platform's create() resolves native modules
    // and library plugins out of them. A failed or blocked boot puts both pointers back so the
    // surviving old platform keeps claiming what it booted with.
    const previousAssets = this.assets;
    const previousAppPlugins = this.appPlugins;
    this.publishAssets(opts.assetsDir);
    this.publishAppPlugins(opts.appPluginsDir);

    let result;
    try {
      result = await upgrade({
        current: opts.current,
        impl: opts.bundle.impl,
        iface: opts.bundle.iface,
        resources: this.resources,
        ...(opts.admit !== undefined ? { admit: opts.admit as never } : {}),
      });
    } catch (err) {
      this.publishAssets(previousAssets);
      this.publishAppPlugins(previousAppPlugins);
      throw err;
    }
    if (result.status === "blocked") {
      this.publishAssets(previousAssets);
      this.publishAppPlugins(previousAppPlugins);
      return {
        status: "blocked",
        dropped: result.dropped,
        missing: result.missing,
        invalid: result.invalid,
      };
    }
    if (result.status === "failed") {
      this.publishAssets(previousAssets);
      this.publishAppPlugins(previousAppPlugins);
      await this.recoverPrevious(result.doc);
      throw new Error(`the pushed platform failed to boot: ${errMsg(result.error)}`);
    }

    this.instance = result.instance as Instance<Api>;
    this.current = opts.bundle;
    this.webMem = opts.webMem;
    this.activeGeneration = opts.generation;
    this.activePlatformPath = opts.platformPath;
    this.activeWebPath = opts.webPath;
    this.activeWebRev = opts.webRev;

    const persisted = await opts.persist();
    return {
      status: "ok",
      mode: result.mode,
      impl: opts.bundle.id,
      source: opts.source,
      web: { rev: opts.webRev },
      persisted,
    };
  }

  private async doUpgradeAll(
    target: UpgradeAllTarget,
    admit?: (instance: Instance<Api>) => Promise<string | null> | string | null,
  ): Promise<UpgradeOutcome> {
    if (target.resident !== undefined) this.assertResident(target.resident);
    const current = await this.ensure();

    if (typeof target.web["index.html"] !== "string") {
      throw new Error("web dist manifest has no index.html");
    }
    const webMem = new Map<string, Buffer>();
    for (const [rel, b64] of Object.entries(target.web)) {
      if (!isSafeRelPath(rel)) throw new Error(`unsafe path in web dist manifest: ${rel}`);
      webMem.set(rel, Buffer.from(b64, "base64"));
    }

    const { file: platformPath, sha: platformSha } = await this.storePlatformBundle(
      target.platform,
    );
    const bundle =
      this.activePlatformPath === platformPath
        ? this.current
        : await this.importBundleFile(platformPath);
    const source = target.source ?? null;
    const assetsDir = target.assets ? await this.materializeAssets(target.assets) : null;
    const digest = filesDigest(target.web);
    const webRev = digest.slice(0, 12);
    const webSha = digest.slice(0, 16);
    const webPath = path.resolve(this.storeDir, "web", `${webSha}.webz`);

    return this.swapRelease({
      current,
      bundle,
      webMem,
      webRev,
      platformPath,
      webPath,
      assetsDir,
      appPluginsDir: null,
      generation: null,
      source,
      admit,
      persist: async () => {
        const gz = zlib.gzipSync(Buffer.from(JSON.stringify({ files: target.web })));
        const blobs = [
          sha256(Buffer.from(target.platform, "utf8")),
          sha256(Buffer.from(target.cli, "utf8")),
          ...[...webMem.values()].map(sha256),
        ];
        return this.persistVersion(platformSha, target.cli, gz, webSha, assetsDir, source, blobs);
      },
    });
  }

  /**
   * Boot-failure recovery: re-boot the version that was running before the failed
   * upgrade, from its own parked document.
   */
  private async recoverPrevious(doc: Json): Promise<void> {
    try {
      const bundle = this.current;
      this.instance = (await boot(bundle.impl, bundle.iface, doc, this.resources)) as Instance<Api>;
    } catch (err) {
      this.warn(
        `boot-failure recovery failed too — the process serves a half-stopped App until ` +
          `a successful push or a restart: ${errMsg(err)}`,
      );
    }
  }

  /**
   * Layer (a) core: import one JS file. Content-addressed immutable bundles under
   * `<storeDir>/.../platform/<hex>.mjs` use their stable `file://` URL so identical bytes reuse
   * Node's ESM module namespace across swaps without leaking a new namespace per update;
   * non-content-addressed paths stay cache-busted with `?v=...`.
   */
  private async importBundleFile(file: string): Promise<PlatformBundle> {
    const resolved = path.resolve(file);
    if (!fs.existsSync(resolved)) throw new Error(`bundle file '${file}' does not exist`);
    const storeRoot = path.resolve(this.storeDir) + path.sep;
    const isContentAddressed =
      resolved.startsWith(storeRoot) &&
      path.basename(path.dirname(resolved)) === "platform" &&
      /^[0-9a-f]{16,64}\.mjs$/.test(path.basename(resolved));
    const url = isContentAddressed
      ? pathToFileURL(resolved).href
      : `${pathToFileURL(resolved).href}?v=${Date.now()}`;
    const mod = (await import(url)) as { hotPlatform?: PlatformBundle };
    if (mod.hotPlatform === undefined) {
      throw new Error(`${file} does not export 'hotPlatform'`);
    }
    if (mod.hotPlatform.context === undefined) {
      throw new Error(`${file}'s 'hotPlatform' has no 'context'`);
    }
    return mod.hotPlatform;
  }

  /**
   * Materializes the inline platform bundle (the single-file ESM sent in the
   * request body) to disk and returns its path and sha — how a push reaches a
   * runtime over HTTP alone: the bytes travel in the request, the server writes
   * them, then loads them via importBundleFile. Only the platform artifact needs
   * this treatment: it is the only one of the three this process ever imports
   * and boots. The cli artifact is never imported here (see persistVersion) — it
   * goes straight from request body to content-addressed store.
   *
   * It lands at its FINAL content-addressed path, before the boot that decides
   * whether it will be committed, so the bytes exist on disk exactly once: an
   * upload area separate from the store would hold a second copy of every bundle
   * ever pushed, under no sweep (pruneStore only knows the store). The cost is
   * that a push which fails to boot leaves an unreferenced file behind; the next
   * successful push's prune collects it, and the committed version is force-kept
   * regardless of how many failures sit between them.
   *
   * The write goes through writeStoreFile, which matters more here than for the other
   * two artifacts: this path is taken before the commit, so an idempotent re-push aims
   * at the exact file the current manifest points at — and the running version boots
   * from it.
   */
  private async storePlatformBundle(content: string): Promise<{ file: string; sha: string }> {
    const sha = sha1(content).slice(0, 16);
    const dir = path.join(this.storeDir, "platform");
    await fsp.mkdir(dir, { recursive: true });
    const file = path.join(dir, `${sha}.mjs`);
    await writeStoreFile(file, Buffer.from(content, "utf8"));
    return { file, sha };
  }

  // -- Web platform (the frontend package's built dist) ---------------------

  /**
   * The pushed web dist held in memory (relPath → bytes) — always installed
   * together with a platform + cli version (see doUpgradeAll); never written or
   * read file-by-file (see persistVersion). Null before anything has ever been
   * pushed or restored.
   */
  private webMem: Map<string, Buffer> | null = null;

  /** Static hosting's resolution: an in-memory pushed/restored dist, or null (the caller falls back to the configured webDist). */
  resolveWebSource(): { kind: "mem"; files: Map<string, Buffer> } | null {
    return this.webMem !== null ? { kind: "mem", files: this.webMem } : null;
  }

  // -- Persistence ----------------------------------------------------------

  /**
   * Unpacks a push's assets under store/assets/<sha>/, content-addressed like every other
   * artifact so an unchanged set reuses its directory. Modes are restored from the push's
   * `exec` list: an asset arrives as base64 with no mode of its own, and a helper binary
   * without its exec bit is exactly the failure this whole path exists to avoid.
   *
   * An identical set is NOT re-written. That is a correctness requirement, not a saving:
   * these assets are native modules, and on Windows the copies from the last push are
   * mapped into this very process — reopening one for writing fails with EBUSY and takes
   * the whole upgrade down with it. The directory name already proves the content
   * matches; MATERIALIZED, written last, is what proves the directory is complete, so a
   * push interrupted halfway is repaired rather than trusted.
   */
  private async materializeAssets(assets: UpgradeAssets): Promise<string> {
    // Every file goes through the blob store first, so a set is one map of relPath → sha256
    // whether its content arrived in this push or was already here.
    const files: Record<string, string> = {};
    for (const [rel, b64] of Object.entries(assets.files)) {
      if (!isSafeRelPath(rel)) throw new Error(`unsafe path in assets manifest: ${rel}`);
      files[rel] = await this.storeBlob(Buffer.from(b64, "base64"));
    }

    const sha = recordDigest(files).slice(0, 16);
    const dir = path.join(this.storeDir, "assets", sha);
    const marker = path.join(dir, MATERIALIZED);
    if (fs.existsSync(marker)) return dir;

    const exec = new Set(assets.exec ?? []);
    for (const [rel, blob] of Object.entries(files)) {
      const file = path.join(dir, rel);
      await fsp.mkdir(path.dirname(file), { recursive: true });
      // Repairing an incomplete directory: whatever already matches is left alone. The
      // content comes from the blob store, never from the payload — after the first push
      // of a given file the payload does not carry it any more.
      const content = await fsp.readFile(this.blobPath(blob));
      if (!(await sameFileContent(file, content))) await fsp.writeFile(file, content);
      // Explicit chmod: writeFile's mode is masked by umask, and ignored outright when
      // the file already exists (a reused, content-addressed directory).
      await fsp.chmod(file, exec.has(rel) ? 0o755 : 0o644);
    }
    const record: AssetsRecord = { files };
    await fsp.writeFile(path.join(dir, ASSETS_RECORD), JSON.stringify(record));
    await fsp.writeFile(marker, sha);
    return dir;
  }

  /**
   * `store/blobs/<first two hex digits>/<sha256>`: one file per distinct content, shared by
   * every assets set, spread over 256 subdirectories — a store holds thousands of blobs, and
   * one directory that size is slow to create in, list and sweep.
   */
  private blobPath(sha: string): string {
    return path.join(this.storeDir, "blobs", sha.slice(0, 2), sha);
  }

  /** Writes a blob under its hash (a no-op when it is already there) and returns the hash. */
  async storeBlob(content: Buffer): Promise<string> {
    const sha = sha256(content);
    const file = this.blobPath(sha);
    if (!fs.existsSync(file)) {
      await fsp.mkdir(path.dirname(file), { recursive: true });
      // Written beside and renamed in: a crash mid-write must not leave a blob whose name
      // promises content it does not have.
      const tmp = `${file}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, content);
      await fsp.rename(tmp, file);
    }
    return sha;
  }

  /** The bytes of a blob the store holds, or null: what a push that names its parts by hash is resolved from. */
  readBlob(sha: string): Buffer | null {
    if (!isBlobName(sha)) return null;
    try {
      return fs.readFileSync(this.blobPath(sha));
    } catch {
      return null;
    }
  }

  /**
   * Which of these blobs the store does NOT hold — what a pusher asks before it sends, so
   * an unchanged native module or plugin never crosses the wire twice.
   */
  missingBlobs(hashes: readonly string[]): string[] {
    return hashes.filter((sha) => !isBlobName(sha) || !fs.existsSync(this.blobPath(sha)));
  }

  /** Points the registry at this version's assets (or clears it when a push has none). */
  private publishAssets(dir: string | null): void {
    this.assets = dir;
  }

  /**
   * Where the current version's native-module assets live, or null when none were
   * pushed. A declared member of the hmr capability (see HMR_INTERFACES), read by
   * the bundle's pty loader — not a registry key: the host is already the claimed
   * object, so its per-push state belongs on it.
   */
  assetsDir(): string | null {
    return this.assets;
  }

  private publishAppPlugins(dir: string | null): void {
    this.appPlugins = dir;
  }

  /** Generation-owned flat `app-plugins/` directory, or null when using assets/installed defaults. */
  appPluginsDir(): string | null {
    return this.appPlugins;
  }

  /**
   * Content-addresses the cli bundle (never imported — just stored, for packages/cli's
   * own loader to pick up) and the web gzip artifact next to the platform bundle the
   * boot already stored (its CODE only — see the module doc: state is never
   * persisted), then flips harness.json ONCE — `platform`, `cli`, and `web` all land in the SAME atomic
   * rename, never three separate commits that could leave one pointer ahead of the
   * others. `platform.bundle` and `cli.bundle` are genuinely independent files
   * (distinct content, distinct sha) rather than the same physical bundle under two
   * manifest keys.
   *
   * Returns whether the commit succeeded — the caller surfaces this to clients
   * (`persisted` in UpgradeOutcome) so a live swap that could not be written to disk
   * is visibly at risk of reverting on the next restart, rather than silently ok.
   */
  private async persistVersion(
    platformSha: string,
    cliContent: string,
    webGz: Buffer,
    webSha: string,
    assetsDir: string | null,
    source: GitSource | null,
    blobs: string[],
  ): Promise<boolean> {
    try {
      // The platform bundle is already in the store: storePlatformBundle put it at its
      // content-addressed path so the boot could import it from there, through the same
      // writeStoreFile the other two artifacts go through.
      const cliSha = sha1(cliContent).slice(0, 16);
      const cliDir = path.join(this.storeDir, "cli");
      await fsp.mkdir(cliDir, { recursive: true });
      await writeStoreFile(path.join(cliDir, `${cliSha}.mjs`), Buffer.from(cliContent, "utf8"));

      const webDir = path.join(this.storeDir, "web");
      await fsp.mkdir(webDir, { recursive: true });
      await writeStoreFile(path.join(webDir, `${webSha}.webz`), webGz);

      await this.commitManifest(() => ({
        platform: { bundle: `store/platform/${platformSha}.mjs` },
        cli: { bundle: `store/cli/${cliSha}.mjs` },
        web: { manifest: `store/web/${webSha}.webz` },
        ...(assetsDir === null
          ? {}
          : { assets: { dir: path.relative(this.hmrDir, assetsDir).split(path.sep).join("/") } }),
        // Provenance travels with the version it describes, so `penguin version` on this
        // machine can name the revision a pushed harness came from — the bundles are
        // content-addressed and say nothing about their origin on their own.
        ...(source === null ? {} : { source }),
        pushedAt: new Date().toISOString(),
        blobs,
      }));
      return true;
    } catch (err) {
      this.warn(`update not persisted (filesystem unavailable?): ${errMsg(err)}`);
      return false;
    }
  }

  /** Writes and atomically replaces harness.json (the single commit point for a whole version). */
  private async commitManifest(next: () => Manifest): Promise<void> {
    // Preserve any local install receipt without following symlinks; rethrow read failures so an
    // unreadable harness.json is never overwritten in a writable directory.
    let raw: string | null = null;
    try {
      if (!(await fsp.lstat(this.manifestPath)).isFile()) {
        throw new Error("harness.json is not a regular file");
      }
      raw = await fsp.readFile(this.manifestPath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    let installActivation: Manifest["installActivation"];
    if (raw !== null) {
      try {
        const act = (JSON.parse(raw) as Record<string, unknown> | null)?.installActivation as
          Record<string, unknown> | undefined;
        const image = act?.image;
        const id = act?.id;
        if (typeof image === "string" && image && typeof id === "string" && id) {
          installActivation = { image, id };
        }
      } catch {
        // Corrupt JSON holds no valid receipt and remains rewritable by a push (see restore()).
      }
    }
    await fsp.mkdir(this.hmrDir, { recursive: true });
    const manifest: Manifest = installActivation ? { ...next(), installActivation } : next();
    const tmp = `${this.manifestPath}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(manifest, null, 2), { flush: true });
    // Atomic within the same directory/filesystem (libuv maps this to
    // MoveFileEx REPLACE_EXISTING on Windows, rename(2) on POSIX).
    await fsp.rename(tmp, this.manifestPath);
    await this.pruneStore(manifest);
  }

  /**
   * Store GC: keep the STORE_KEEP most recently written of each artifact, plus the one
   * harness.json references, which is kept whether or not recency would have. Best-effort;
   * ordered after the manifest flip so nothing referenced can be pruned. `platform`, `cli`,
   * `web` and the assets directories are independent subtrees (no shared file to piggyback a
   * sweep on), so each gets its own pass.
   */
  private async pruneStore(manifest: Manifest): Promise<void> {
    const keepNewest = async (
      dir: string,
      keys: (name: string) => string | null,
      referenced: string | null,
      remove: (key: string) => Promise<void>,
    ): Promise<void> => {
      let names: string[];
      try {
        names = await fsp.readdir(dir);
      } catch {
        return;
      }
      const byKey = new Map<string, number>();
      for (const name of names) {
        const key = keys(name);
        if (key === null) continue;
        try {
          const mtime = (await fsp.stat(path.join(dir, name))).mtimeMs;
          byKey.set(key, Math.max(byKey.get(key) ?? 0, mtime));
        } catch {
          // raced with a concurrent prune
        }
      }
      const ranked = [...byKey.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
      const kept = new Set(ranked.slice(0, STORE_KEEP));
      if (referenced !== null) kept.add(referenced);
      for (const key of ranked) {
        if (!kept.has(key)) await remove(key).catch(() => undefined);
      }
    };

    const platformDir = path.join(this.storeDir, "platform");
    const platformBundleRef = manifest.platform?.bundle.match(/([0-9a-f]+)\.mjs$/)?.[1] ?? null;
    await keepNewest(
      platformDir,
      (name) => /^([0-9a-f]+)\.mjs$/.exec(name)?.[1] ?? null,
      platformBundleRef,
      (sha) => fsp.rm(path.join(platformDir, `${sha}.mjs`), { force: true }),
    );

    const cliDir = path.join(this.storeDir, "cli");
    const cliRef = manifest.cli?.bundle.match(/([0-9a-f]+)\.mjs$/)?.[1] ?? null;
    await keepNewest(
      cliDir,
      (name) => /^([0-9a-f]+)\.mjs$/.exec(name)?.[1] ?? null,
      cliRef,
      (sha) => fsp.rm(path.join(cliDir, `${sha}.mjs`), { force: true }),
    );

    const webDir = path.join(this.storeDir, "web");
    const webRef = manifest.web?.manifest.match(/([0-9a-f]+)\.webz$/)?.[1] ?? null;
    await keepNewest(
      webDir,
      (name) => /^([0-9a-f]+)\.webz$/.exec(name)?.[1] ?? null,
      webRef,
      (sha) => fsp.rm(path.join(webDir, `${sha}.webz`), { force: true }),
    );

    // Pre-store pushes staged the platform bundle in `hmr/uploads/` before importing it
    // and then wrote a second copy into the store; nothing ever read the staged copy
    // again and no sweep covered that directory. Removing it here is one line in the
    // sweep that already owns disk reclamation, rather than a migration step.
    await fsp
      .rm(path.join(this.hmrDir, "uploads"), { recursive: true, force: true })
      .catch(() => undefined);

    // Assets are directories, not single files; otherwise the same keep-newest rule.
    const assetsRoot = path.join(this.storeDir, "assets");
    const assetsRef = manifest.assets?.dir.match(/([0-9a-f]+)$/)?.[1] ?? null;
    await keepNewest(
      assetsRoot,
      (name) => (/^[0-9a-f]+$/.test(name) ? name : null),
      assetsRef,
      (sha) => fsp.rm(path.join(assetsRoot, sha), { recursive: true, force: true }),
    );

    const generationsRoot = path.join(this.storeDir, "generations");
    const genRef =
      (isGenerationId(manifest.generation) ? manifest.generation : null) ??
      manifest.appPlugins?.dir.match(/^store\/generations\/([0-9a-f]{16,64})\//)?.[1] ??
      null;
    await keepNewest(
      generationsRoot,
      (name) => (isGenerationId(name) ? name : null),
      genRef,
      (id) => fsp.rm(path.join(generationsRoot, id), { recursive: true, force: true }),
    );

    // Blobs are shared by every assets set and by the committed version's own parts, so
    // they are collected LAST, against what the sweep above left: a blob neither a
    // remaining set nor the version records is unreachable. A set without a record
    // (materialized before records existed) keeps nothing alive through the blob store
    // because it never read from it, and its own files stay untouched.
    const live = new Set<string>(manifest.blobs ?? []);
    for (const name of await fsp.readdir(assetsRoot).catch(() => [] as string[])) {
      try {
        const record = JSON.parse(
          await fsp.readFile(path.join(assetsRoot, name, ASSETS_RECORD), "utf8"),
        ) as AssetsRecord;
        for (const sha of Object.values(record.files)) live.add(sha);
      } catch {
        // No record, or an unreadable one: nothing to keep alive from here.
      }
    }
    const blobsDir = path.join(this.storeDir, "blobs");
    for (const shard of await fsp.readdir(blobsDir).catch(() => [] as string[])) {
      const shardDir = path.join(blobsDir, shard);
      if (!/^[0-9a-f]{2}$/.test(shard)) {
        // A blob from the flat layout this store used before (or a stray temp file): nothing
        // resolves it any more, so it goes; a push that needs its content uploads it again.
        if (isBlobName(shard) || shard.endsWith(".tmp")) {
          await fsp.rm(shardDir, { force: true }).catch(() => undefined);
        }
        continue;
      }
      const names = await fsp.readdir(shardDir).catch(() => [] as string[]);
      let left = names.length;
      for (const name of names) {
        if ((isBlobName(name) && !live.has(name)) || name.endsWith(".tmp")) {
          await fsp.rm(path.join(shardDir, name), { force: true }).catch(() => undefined);
          left -= 1;
        }
      }
      if (left === 0) await fsp.rmdir(shardDir).catch(() => undefined);
    }
  }

  /** Process-exit sweep only; never part of an upgrade. */
  dispose(): void {
    this.instance?.dispose();
    this.instance = null;
    this.resources.disposeAll();
  }
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const SRI_SHA512_RE = /^sha512-([A-Za-z0-9+/]{86}==)$/;

/** Canonical SRI SHA-512 integrity string (`sha512-<86 base64 chars>==`). */
export function isResidentIntegrity(value: unknown): value is string {
  const b64 = typeof value === "string" ? SRI_SHA512_RE.exec(value)?.[1] : undefined;
  if (b64 === undefined) return false;
  const raw = Buffer.from(b64, "base64");
  return raw.length === 64 && raw.toString("base64") === b64;
}

/** A blob is named by the lowercase hex sha256 of its content, nothing else. */
export function isBlobName(name: string): boolean {
  return /^[0-9a-f]{64}$/.test(name);
}

/** A prepared local generation id is strictly lowercase hex (16-64 chars), never a path. */
export function isGenerationId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{16,64}$/.test(value);
}

function sha256(content: Buffer): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

function sha1(content: string): string {
  return crypto.createHash("sha1").update(content).digest("hex");
}

/**
 * The name of a materialized assets directory: a hash over relPath → sha256, so the same
 * files name the same directory whether they arrived inline or by manifest, and a set is
 * never written twice.
 */
function recordDigest(files: Record<string, string>): string {
  const hash = crypto.createHash("sha1");
  for (const rel of Object.keys(files).sort()) hash.update(rel).update("\0").update(files[rel]!);
  return hash.digest("hex");
}

/** Content hash over a web dist manifest: stable across re-pushes of identical content. */
function filesDigest(files: Record<string, string>): string {
  const hash = crypto.createHash("sha1");
  for (const rel of Object.keys(files).sort()) hash.update(rel).update("\0").update(files[rel]!);
  return hash.digest("hex");
}

/**
 * Writes one content-addressed artifact. A file that already holds these exact bytes is left
 * untouched — the store is keyed by content hash, so re-pushing a version (an idempotent push, a
 * rollback to something installed before) otherwise rewrites the very file the committed manifest
 * points at, and a crash during that rewrite truncates a bundle the runtime still needs to boot.
 * Anything else is written to a temp file and renamed into place, so an interrupted write leaves
 * the store's previous state rather than a half-written artifact under a hash that promises
 * complete content.
 */
async function writeStoreFile(file: string, content: Buffer): Promise<void> {
  if (await sameFileContent(file, content)) return;
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    await fsp.writeFile(tmp, content, { flush: true });
    await fsp.rename(tmp, file);
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}

/** Whether `file` already holds exactly these bytes (missing/unreadable counts as no). */
async function sameFileContent(file: string, content: Buffer): Promise<boolean> {
  try {
    const stat = await fsp.stat(file);
    if (!stat.isFile() || stat.size !== content.length) return false;
    return (await fsp.readFile(file)).equals(content);
  } catch {
    return false;
  }
}

/** No absolute paths, no `..` segments — the map is looked up by exact key, but a malformed key must never be stored. */
function isSafeRelPath(rel: string): boolean {
  if (rel === "" || rel.startsWith("/") || rel.includes("\\")) return false;
  return rel.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

/** Decodes a gzip(JSON.stringify({ files })) artifact into its manifest. */
function filesFromGzip(gz: Buffer): Record<string, string> {
  let parsed: { files?: unknown };
  try {
    parsed = JSON.parse(zlib.gunzipSync(gz).toString("utf8")) as { files?: unknown };
  } catch (err) {
    throw new Error(`invalid gzip web dist artifact: ${errMsg(err)}`);
  }
  if (typeof parsed.files !== "object" || parsed.files === null) {
    throw new Error("gzip web dist artifact has no `files`");
  }
  return parsed.files as Record<string, string>;
}

/** Decodes a gzip artifact straight into the in-memory relPath → bytes map (the restore path). */
function filesMapFromGzip(gz: Buffer): Map<string, Buffer> {
  const files = filesFromGzip(gz);
  const mem = new Map<string, Buffer>();
  for (const [rel, b64] of Object.entries(files)) {
    if (!isSafeRelPath(rel)) throw new Error(`unsafe path in web dist manifest: ${rel}`);
    mem.set(rel, Buffer.from(b64, "base64"));
  }
  return mem;
}
