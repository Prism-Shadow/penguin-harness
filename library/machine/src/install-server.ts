/**
 * Installing THIS server's build onto another machine, from inside the server process —
 * platform code, so the whole capability travels by hot push (see packages/hmr/README.md).
 *
 * Nothing installable is produced here. The far side runs the ordinary release installer
 * ONLINE, pinned to this server's own base release, so the program tree — launchers, libs,
 * web assets, bundled runtime — is the standard artifact downloaded from the release
 * sources, exactly as a person installing by hand would get it. What this code adds is only
 * what makes the remote THIS machine's peer rather than a stock install: the hmr state
 * (harness.json + store/) is streamed across afterwards, so the remote's next boot runs the
 * same pushed platform, web and CLI this server runs (hmr/host.ts's restore).
 *
 * The remote therefore needs its own route to the release sources (GitHub or the OSS
 *  mirror); the ssh channel carries only the installer script and the store.
 *
 * The remote is left with exactly what a local install plus a push leaves: the program
 * directory, the `~/.local/bin/penguin` symlink on POSIX, and the data root's hmr/ state.
 * No sudo, no service units, no profile edits, and the rest of the data root is untouched.
 */
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  carriedStore,
  hasMatchedHostAppPlugins,
  isStrippedCarriedImage,
  resolveCarriedExportAppPlugins,
  type CarriedAssetEntry,
} from "@prismshadow/penguin-library-bootstrap/carried-store";
import * as tar from "tar";
import { runInstallScriptCommand, unpackStoreCommand } from "./commands.js";
import type { RemoteTarget } from "./commands.js";
import { parseProbeOutput, posixProbe, windowsProbe } from "./detect.js";
import type { RemoteIdentity, RemotePlatform } from "./detect.js";
import type { RemoteLayout } from "./layout.js";
import { connectionTo } from "./transport/index.js";
import { sshFailureText, sshRefusal } from "./ssh-failure.js";
import { parseReleaseReach, releaseReachCommand } from "./diagnose.js";
import type { MachineChannel } from "./transport/index.js";

/**
 * The hmr state an install replicates — `harness.json` and `store/` of `hmrDir` — as one
 * tar.gz, packed in this process rather than by this machine's `tar`.
 *
 * In process because the far side is another kind of machine. macOS's bsdtar adds an
 * AppleDouble `._<name>` member for every file that carries extended attributes (which
 * files written on a Mac usually do: `com.apple.provenance`), and the far side extracts
 * those as files: an `archives/._node-pty.tgz` beside the real archive is then "an
 * archive" the platform tries to unpack at boot. `portable` also drops this machine's
 * owners and ids, which mean nothing over there. Modes are kept: an exec bit is the one
 * piece of metadata the store needs (hmr/pushed-build.ts).
 */
/**
 * Collects the store entries referenced by the server's own `harness.json` so replication
 * skips obsolete versions and `*.tmp` files. Missing declared artifacts fail up front.
 */
function referencedStoreEntries(
  hmrDir: string,
  harnessText: string,
): { entries: string[]; assetsDir?: string; manifest: unknown } | null {
  let manifest: {
    platform?: { bundle?: unknown };
    cli?: { bundle?: unknown };
    web?: { manifest?: unknown };
    assets?: { dir?: unknown };
    blobs?: unknown;
  } | null;
  try {
    manifest = JSON.parse(harnessText) as typeof manifest;
  } catch {
    return null;
  }
  if (manifest === null || typeof manifest !== "object") return null;

  const storeRoot = path.resolve(hmrDir, "store");
  const insideStore = (root: string, target: string): string | null => {
    const rel = path.relative(root, target);
    if (rel === "" || rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      return null;
    }
    return rel;
  };
  const entries = new Set<string>();
  const addArtifact = (field: string, rel: unknown, directory = false): string => {
    if (typeof rel !== "string" || rel === "" || rel.includes("\0") || rel.includes("\\")) {
      throw new Error(`harness.json ${field} must be a store path: ${JSON.stringify(rel)}`);
    }
    const resolved = path.resolve(hmrDir, rel);
    const inside = insideStore(storeRoot, resolved);
    if (inside === null) {
      throw new Error(`harness.json ${field} must be a store path: ${JSON.stringify(rel)}`);
    }
    const stat = fs.statSync(resolved, { throwIfNoEntry: false });
    if (stat === undefined || (directory ? !stat.isDirectory() : !stat.isFile())) {
      throw new Error(`harness.json ${field} is missing from the store: ${JSON.stringify(rel)}`);
    }
    if (insideStore(fs.realpathSync(storeRoot), fs.realpathSync(resolved)) === null) {
      throw new Error(`harness.json ${field} must be a store path: ${JSON.stringify(rel)}`);
    }
    const canonical = `store/${inside.split(path.sep).join("/")}`;
    entries.add(canonical);
    return canonical;
  };

  if (manifest.platform !== undefined) addArtifact("platform.bundle", manifest.platform?.bundle);
  if (manifest.cli !== undefined) addArtifact("cli.bundle", manifest.cli?.bundle);
  if (manifest.web !== undefined) addArtifact("web.manifest", manifest.web?.manifest);
  const assetsDir =
    manifest.assets === undefined
      ? undefined
      : addArtifact("assets.dir", manifest.assets?.dir, true);

  const addBlob = (sha: unknown) => {
    if (typeof sha !== "string" || !/^[0-9a-f]{64}$/.test(sha)) return;
    const rel = `store/blobs/${sha.slice(0, 2)}/${sha}`;
    if (fs.existsSync(path.join(hmrDir, rel))) entries.add(rel);
  };
  if (Array.isArray(manifest.blobs)) {
    for (const sha of manifest.blobs) addBlob(sha);
  }
  if (assetsDir !== undefined) {
    const assetsManifest = path.join(hmrDir, assetsDir, ".manifest.json");
    if (fs.existsSync(assetsManifest)) {
      try {
        const rec = JSON.parse(fs.readFileSync(assetsManifest, "utf8")) as {
          files?: Record<string, unknown>;
        };
        if (rec.files && typeof rec.files === "object") {
          for (const sha of Object.values(rec.files)) addBlob(sha);
        }
      } catch {
        /* ignore unreadable .manifest.json */
      }
    }
  }
  return {
    entries: [...entries].sort(),
    ...(assetsDir !== undefined ? { assetsDir } : {}),
    manifest,
  };
}

/** Strips machine-local `installActivation` receipts before sending `harness.json` to another host. */
function exportHarnessBytes(harnessText: string, manifest: unknown): Buffer {
  if (
    manifest !== null &&
    typeof manifest === "object" &&
    !Array.isArray(manifest) &&
    "installActivation" in manifest
  ) {
    const copy = { ...(manifest as Record<string, unknown>) };
    delete copy.installActivation;
    return Buffer.from(JSON.stringify(copy, null, 2), "utf8");
  }
  return Buffer.from(harnessText, "utf8");
}

export async function packHmrState(
  hmrDir: string,
  expectedHarness?: string,
  stageName = "harness.json.next",
  argv1: string | undefined = process.argv[1],
): Promise<Buffer> {
  const harnessText = fs.readFileSync(path.join(hmrDir, "harness.json"), "utf8");
  if (expectedHarness !== undefined && harnessText.trim() !== expectedHarness.trim()) {
    throw new Error("harness.json changed after the push was planned");
  }
  const referenced = referencedStoreEntries(hmrDir, harnessText);
  const assetsAbs =
    referenced?.assetsDir !== undefined ? path.join(hmrDir, referenced.assetsDir) : null;
  let extraAssets: CarriedAssetEntry[] = [];
  if (referenced !== null && referenced.assetsDir !== undefined) {
    const resolved = resolveCarriedExportAppPlugins(hmrDir, assetsAbs, referenced.manifest, argv1);
    if (!resolved.ok) {
      throw new Error(resolved.reason);
    }
    extraAssets = resolved.assets;
  }
  const entries = referenced?.entries ?? [];
  const unpackedPrefix =
    referenced?.assetsDir !== undefined ? `${referenced.assetsDir}/.unpacked` : null;
  // Emit the harness.json read above (never re-open the live file), strip local activation
  // receipts, supplement hash-matched pre-M5 app-plugins without mutating the source Home,
  // and omit runtime `.unpacked/` caches and `*.tmp` staging entries.
  const archive = tar.create(
    {
      gzip: true,
      cwd: hmrDir,
      portable: true,
      filter: (entryPath) => {
        const normalized = entryPath.replaceAll("\\", "/").replace(/^(?:\.\/)+/, "");
        if (normalized.split("/").some((seg) => seg.endsWith(".tmp"))) return false;
        if (
          unpackedPrefix !== null &&
          (normalized === unpackedPrefix || normalized.startsWith(`${unpackedPrefix}/`))
        ) {
          return false;
        }
        return true;
      },
    },
    [
      ...(entries.length > 0 ? entries : ["store"]),
      ...extraAssets.map(
        (asset) =>
          new tar.WriteEntry(
            {
              path: `${referenced!.assetsDir}/${asset.rel}`,
              type: "File",
              mode: asset.exec ? 0o755 : 0o644,
              mtime: new Date(0),
            },
            asset.bytes,
          ),
      ),
      new tar.WriteEntry(
        { path: stageName, type: "File", mode: 0o644, mtime: new Date() },
        exportHarnessBytes(harnessText, referenced?.manifest),
      ),
    ],
  );
  return Buffer.from(await new Response(archive).arrayBuffer());
}

/** The uplink a transfer's deadline is sized for: a slow home line, 256 kbit/s. */
const SLOW_UPLINK_BYTES_PER_SECOND = 32 * 1024;

/**
 * How long sending `payload` over the session may take before it counts as hung: the bulk
 * default, or longer for a payload that would not cross a slow uplink in it — base64 on the
 * wire (4/3), which is how the session carries stdin (transport/ssh-session.ts).
 */
export function transferTimeoutMs(payload: Buffer): number {
  return Math.max(10 * 60_000, transferBudgetMs(payload.byteLength));
}

/** How long `bytes` take to cross the session over a slow uplink, base64 on the wire (4/3). */
export function transferBudgetMs(bytes: number): number {
  return Math.ceil(((bytes * 4) / 3 / SLOW_UPLINK_BYTES_PER_SECOND) * 1000);
}

/**
 * How many bytes the hmr state an install replicates (packHmrState) holds before compression:
 * the files its harness.json references, which bounds what crosses the link from above. Zero
 * when there is no state to read — nothing pushed, or a manifest the pack would refuse anyway.
 * Read off the event loop: a store can be thousands of files.
 */
export async function hmrStateBytes(
  hmrDir: string,
  argv1: string | undefined = process.argv[1],
): Promise<number> {
  let referenced: ReturnType<typeof referencedStoreEntries>;
  try {
    const harnessText = await fs.promises.readFile(path.join(hmrDir, "harness.json"), "utf8");
    referenced = referencedStoreEntries(hmrDir, harnessText);
  } catch {
    return 0;
  }
  if (referenced === null) return 0;
  const skipped = referenced.assetsDir === undefined ? null : `${referenced.assetsDir}/.unpacked`;
  const sizeOf = async (rel: string): Promise<number> => {
    if (rel === skipped || rel.endsWith(".tmp")) return 0;
    const stat = await fs.promises.lstat(path.join(hmrDir, rel)).catch(() => null);
    if (stat === null) return 0;
    if (!stat.isDirectory()) return stat.isFile() ? stat.size : 0;
    const names = await fs.promises.readdir(path.join(hmrDir, rel));
    let total = 0;
    for (const name of names) total += await sizeOf(`${rel}/${name}`);
    return total;
  };
  let total = 0;
  for (const entry of referenced.entries) total += await sizeOf(entry);
  if (referenced.assetsDir !== undefined) {
    try {
      const resolved = resolveCarriedExportAppPlugins(
        hmrDir,
        path.join(hmrDir, referenced.assetsDir),
        referenced.manifest,
        argv1,
      );
      if (resolved.ok) {
        for (const asset of resolved.assets) total += asset.bytes.byteLength;
      }
    } catch {
      // Size estimation stays best-effort; packHmrState surfaces invalid/missing app-plugins on pack.
    }
  }
  return total;
}

/**
 * One line of the installer's output as a person should see it in the job log, or null for
 * none. curl's progress bar redraws itself with carriage returns, so its whole run arrives as
 * one "line" of bars and percentages: what a terminal would show is the last redraw, and a
 * bare bar says nothing the next line ("Bundle checksum OK.") does not.
 */
export function installerLine(raw: string): string | null {
  const shown = raw
    .split("\r")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .pop();
  if (shown === undefined) return null;
  if (/^[#=O\-\s]*\d+(?:\.\d+)?%$/.test(shown) || /^[#=O\-\s]+$/.test(shown)) return null;
  return shown;
}

/**
 * Why the installer stopped, as its own words: its `error:` lines when it said any (every
 * refusal it makes is one — install.sh's `fail`), else its last few lines. When the refusal
 * points at "the error above" — the program it unpacked would not run — the lines just before
 * it lead: they are the program's own error, such as a C library too old for its Node. The
 * whole transcript is already in the job log, line by line; a failure's message is what it says.
 */
export function installerFailure(output: string): string {
  const lines = output
    .split("\n")
    .map((line) => installerLine(line))
    .filter((line): line is string => line !== null);
  const isError = (line: string) => /^error:/i.test(line);
  const first = lines.findIndex(isError);
  if (first === -1) {
    const said = lines.slice(-3).join("\n");
    return said === "" ? "the installer stopped without a message." : said;
  }
  const errors = lines.filter(isError);
  // The installer's own "… checksum OK." and "Installing ..." lines come just before the
  // program runs; a line that says something went well, or names the step it is starting, is
  // not the error it points at.
  const above = errors.some((line) => /\bthe error above\b/i.test(line))
    ? lines
        .slice(Math.max(0, first - ABOVE_LINES), first)
        .filter((line) => !/\bOK\.?$/.test(line) && !/ \.\.\.$/.test(line))
    : [];
  return [...above, ...errors].join("\n");
}

/** How many lines above an installer refusal that points above itself may be the program's own. */
const ABOVE_LINES = 3;

/** Which installer runs the far side; also the asset keys deploy.mjs pushes. */
const installerFileFor = (platform: RemotePlatform): string =>
  platform === "win32" ? "install.ps1" : "install.sh";

/** The version out of a lib/package.json path, or null when it is not a manifest. */
function versionOfManifest(manifestPath: string): string | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (typeof parsed === "object" && parsed !== null) {
      const version = (parsed as { version?: unknown }).version;
      if (typeof version === "string" && version !== "") return version;
    }
  } catch {
    /* absent or damaged: not an install */
  }
  return null;
}

/**
 * What an install would put on the remote: the release this server stands on, plus the hmr
 * state to replicate over it (null when nothing was ever pushed here). `version` is the
 * display form the page and the install records use.
 */
export interface PushPlan {
  /** The base release's version as lib/package.json spells it (no `v`). */
  baseVersion: string;
  /** Raw harness.json text of this server's own hmr state, or null when none exists. */
  harness: string | null;
  /** The hmr directory the store is streamed from; null exactly when `harness` is. */
  hmrDir: string | null;
  version: string;
}

/**
 * The pushed-state suffix of a version: which HARNESS this is — the platform bundle, the CLI
 * bundle and the web artifact, by the content shas a harness.json names them with
 * (`store/platform/<sha>.mjs`, `store/cli/<sha>.mjs`, `store/web/<sha>.webz`), folded into one
 * and shortened. It is what `syncOutOfDate` compares, so it has to move whenever any of the
 * three does: read off the platform bundle alone, a push that changed only the web app or the
 * CLI left every machine "up to date" and was never handed over.
 *
 * The assets are deliberately no part of it. They are what a harness loads — plugins, the
 * native modules it pins — not the harness, and are pushed on their own.
 *
 * A manifest that names the platform bundle alone keeps that bundle's sha; one whose shape
 * this build does not recognize gets a bare marker.
 */
function harnessSuffix(harnessText: string): string {
  try {
    const parsed = JSON.parse(harnessText) as {
      platform?: { bundle?: string };
      cli?: { bundle?: string };
      web?: { manifest?: string };
    };
    return suffixOfHarness(parsed.platform?.bundle, parsed.cli?.bundle, parsed.web?.manifest);
  } catch {
    return "+hmr";
  }
}

/**
 * The suffix for a harness named by its three files, as harnessSuffix describes it: read off a
 * harness.json here, and off a machine's GET /api/version (runningBuild), whose `bundles` are the
 * same three paths — so what a machine says it runs is spelled the way a plan's version is.
 */
function suffixOfHarness(
  platformBundle: string | undefined,
  cliBundle: string | undefined,
  webManifest: string | undefined,
): string {
  const shaOf = (file: string | undefined) => /([0-9a-f]{8,})\.[a-z]+$/.exec(file ?? "")?.[1];
  const platform = shaOf(platformBundle);
  if (platform === undefined) return "+hmr";
  const rest = [shaOf(cliBundle), shaOf(webManifest)].filter(
    (sha): sha is string => sha !== undefined,
  );
  const id =
    rest.length === 0
      ? platform
      : createHash("sha256")
          .update([platform, ...rest].join("\n"))
          .digest("hex");
  return `+hmr.${id.slice(0, 12)}`;
}

/** The platform bundle's content sha, shortened, out of its path (`store/platform/<sha>.mjs`). */
function platformSha(bundle: string | undefined): string | null {
  return /([0-9a-f]{8,})\.mjs$/.exec(bundle ?? "")?.[1]?.slice(0, 12) ?? null;
}

/** What a machine's server says it runs, read from its GET /api/version. */
export interface RunningBuild {
  /** The version of the code answering — what runs there, whatever its disk holds. */
  release: string;
  /** For a person, in the spelling a plan uses: `<release>` or `<release>+hmr.<id12>`. */
  version: string;
  /** The pushed platform it names (its sha, shortened), or null when nothing is pushed there. */
  platform: string | null;
  /**
   * The code answering is a release while a pushed build of something else is committed on
   * that machine's disk: the process is not running that build. A server started from the
   * release's own entry on a root this server pushed to is this case — a release runtime
   * cannot boot a newer pushed platform and falls back to the one it carries, while the
   * report's `harness`, which is read from disk, still names the pushed build.
   *
   * A source build (a deploy.mjs push, a checkout's image) is never release-stamped, so a
   * release answering beside one is not it. The image a release build ships IS
   * release-stamped, and records that release as its revision (deploy.mjs's pushSource): a
   * release answering beside its own release's image runs that very release's code, whichever
   * of the two copies it loaded, and is not foreign.
   */
  foreign: boolean;
}

/**
 * Normalized assets identity from either `store/assets/<sha>` or `store/carried/<id>/assets/<sha>`.
 */
function assetsKey(dir: string | undefined | null): string | null {
  if (typeof dir !== "string") return null;
  const trimmed = dir.replaceAll("\\", "/").replace(/\/+$/, "");
  if (trimmed === "") return null;
  const match = /(?:^|\/)assets\/([^/]+)$/.exec(trimmed);
  return match?.[1] ?? trimmed;
}

/**
 * Assets identity reported on `GET /api/version` or `GET /api/handshake`, kept off the enumerable
 * shape of `RunningBuild` so `runningBuild` preserves its four-field contract while `runsPlan`
 * compares assets (including Setting) alongside the platform bundle.
 */
const runningBuildAssets = new WeakMap<RunningBuild, string | null | undefined>();

/** Normalized assets identity carried by a `RunningBuild` parsed via `runningBuild`, or null. */
export function runningBuildAssetsKey(build: RunningBuild): string | null {
  return runningBuildAssets.get(build) ?? null;
}

/** Normalized assets identity named by a plan's `harness.json`, or null. */
export function planAssetsKey(plan: PushPlan): string | null {
  if (plan.harness === null) return null;
  try {
    const parsed = JSON.parse(plan.harness) as { assets?: { dir?: unknown } };
    return assetsKey(typeof parsed.assets?.dir === "string" ? parsed.assets.dir : undefined);
  } catch {
    return null;
  }
}

function safeAssetsAbs(hmrDir: string, rawDir: unknown): string | null {
  if (
    typeof rawDir !== "string" ||
    !rawDir.startsWith("store/") ||
    rawDir.includes("\\") ||
    rawDir.includes("\0")
  ) {
    return null;
  }
  const parts = rawDir
    .slice("store/".length)
    .split("/")
    .filter((seg) => seg !== "");
  if (parts.length === 0 || parts.some((seg) => seg === "." || seg === "..")) return null;
  return path.join(hmrDir, "store", ...parts);
}

function isStrippedCarriedPlan(hmrDir: string, harness: string | null): boolean {
  if (harness === null) return false;
  try {
    const parsed = JSON.parse(harness) as { assets?: { dir?: unknown } };
    const assetsAbs = safeAssetsAbs(hmrDir, parsed.assets?.dir);
    return isStrippedCarriedImage(parsed, assetsAbs);
  } catch {
    return false;
  }
}

/**
 * Reads a machine's GET /api/version answer (untrusted text off a wire, so the shape is checked
 * rather than assumed); null when it holds no version.
 */
export function runningBuild(report: unknown): RunningBuild | null {
  if (report === null || typeof report !== "object") return null;
  const { version, channel, describe, harness } = report as {
    version?: unknown;
    channel?: unknown;
    describe?: unknown;
    harness?: unknown;
  };
  if (typeof version !== "string" || version === "") return null;
  if (harness === null || harness === undefined || typeof harness !== "object") {
    return { release: version, version, platform: null, foreign: false };
  }
  const { bundles, source, assets } = harness as {
    bundles?: { platform?: unknown; cli?: unknown; web?: unknown };
    source?: { revision?: unknown } | null;
    assets?: unknown;
  };
  const text = (value: unknown) => (typeof value === "string" ? value : undefined);
  const bundle = text(bundles?.platform);
  const ownImage = text(describe) !== undefined && text(source?.revision) === describe;
  const build: RunningBuild = {
    release: version,
    version: version + suffixOfHarness(bundle, text(bundles?.cli), text(bundles?.web)),
    platform: platformSha(bundle) ?? "",
    foreign: channel === "release" && !ownImage,
  };
  const reportedAssets =
    assets === undefined ? undefined : assets === null ? null : assetsKey(text(assets));
  runningBuildAssets.set(build, reportedAssets);
  return build;
}

/**
 * Whether a machine's server runs what `plan` installs: the same pushed platform (its content
 * sha) and assets (including Setting), or — for a plan with nothing pushed — the same release
 * with nothing pushed either. The release half of a pushed build's version is not compared: it
 * is the VERSION of the checkout the build came from, which need not be the release a packaged
 * server stands on.
 */
export function runsPlan(running: RunningBuild, plan: PushPlan): boolean {
  if (plan.harness === null)
    return running.platform === null && running.version === plan.baseVersion;
  if (plan.hmrDir !== null && isStrippedCarriedPlan(plan.hmrDir, plan.harness)) return false;
  let ours: string | null = null;
  let ourAssets: string | null = null;
  try {
    const parsed = JSON.parse(plan.harness) as {
      platform?: { bundle?: unknown };
      assets?: { dir?: unknown };
    };
    ours = platformSha(
      typeof parsed.platform?.bundle === "string" ? parsed.platform.bundle : undefined,
    );
    ourAssets = assetsKey(typeof parsed.assets?.dir === "string" ? parsed.assets.dir : undefined);
  } catch {
    /* a record this build cannot read: compared by its display version below */
  }
  const platformMatches =
    ours === null ? running.version === plan.version : running.platform === ours;
  if (!platformMatches) return false;
  if (ourAssets !== null && runningBuildAssets.has(running)) {
    return runningBuildAssets.get(running) === ourAssets;
  }
  return true;
}

/**
 * Whether two harness.json texts name the same build: the same platform, CLI, web and assets
 * files — the parts, not the record. Carried stores nest the same content-addressed artifacts
 * under `store/carried/<id>/`, so the store-relative artifact path is compared after stripping
 * that prefix. A text this build cannot read as a harness is compared as text.
 */
export function sameBuild(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  const norm = (ptr: unknown): string | null => {
    if (typeof ptr !== "string") return null;
    const trimmed = ptr.replaceAll("\\", "/").replace(/\/+$/, "");
    return trimmed.replace(/^store\/carried\/[^/]+\//, "store/");
  };
  const parts = (text: string): string => {
    try {
      const h = JSON.parse(text) as {
        platform?: { bundle?: unknown };
        cli?: { bundle?: unknown };
        web?: { manifest?: unknown };
        assets?: { dir?: unknown };
      };
      if (typeof h.platform?.bundle !== "string") return text;
      return JSON.stringify([
        norm(h.platform.bundle),
        norm(h.cli?.bundle),
        norm(h.web?.manifest),
        norm(h.assets?.dir),
      ]);
    } catch {
      return text;
    }
  };
  return parts(a) === parts(b);
}

/**
 * Whether a remote disk's `harness.json` already matches `plan`. Never returns true when the
 * sender's own `plan.hmrDir` is a stripped pre-M5 carried store whose manifest omits `app-plugins`
 * from `assets.dir`, so two old Homes carrying the same incomplete manifest never skip repair.
 */
export function planMatchesHarness(plan: PushPlan, remoteHarness: string | null): boolean {
  if (plan.hmrDir !== null && isStrippedCarriedPlan(plan.hmrDir, plan.harness)) return false;
  return sameBuild(remoteHarness, plan.harness);
}

/**
 * What this server installs elsewhere when it has been hot-pushed: the release it stands on,
 * with the pushed state of its data root over it. Null when nothing was pushed here, and for
 * a server that stands on no installed release (installedRelease).
 *
 * A server nothing was pushed to installs the image its release shipped instead
 * (shipped-image.ts), and a source checkout builds one (checkout-image.ts): never the bare
 * release, because every command this side runs on a machine goes through the CLI in that
 * machine's store (commands.ts's remotePenguin), and a bare release leaves the store empty.
 */
export function resolvePushPlan(
  dataRoot: string | null,
  argv1: string | undefined = process.argv[1],
): PushPlan | null {
  const release = installedRelease(argv1);
  if (release === null || dataRoot === null) return null;
  const hmrDir = path.join(dataRoot, "hmr");
  const plan = planOver(release.version, hmrDir);
  if (plan.harness === null) return null;
  // A pre-M5 stripped carried Home whose manifest matches this host's own carried store and
  // validated `app-plugins/` defers to ShippedImage (laid via layCarriedStore with content-addressed
  // assets), so the plan carries the real M5 assets hash without mutating the warm Home.
  if (carriedStore(argv1) !== null) {
    try {
      const parsed = JSON.parse(plan.harness) as { assets?: { dir?: unknown } };
      const assetsAbs = safeAssetsAbs(hmrDir, parsed.assets?.dir);
      if (hasMatchedHostAppPlugins(hmrDir, assetsAbs, parsed, argv1)) return null;
    } catch {
      /* malformed harness.json stays on the direct plan so preflight surfaces the error */
    }
  }
  return plan;
}

/** The install image a release build ships, in its program's `dist/` beside the entry. */
export const SHIPPED_IMAGE = "install-image.gz";

/**
 * The install image the running release shipped — the body the hot push's packer writes
 * (`scripts/deploy.mjs --out`), built from the release's own sources — and the release it
 * stands on. Null for a server that stands on no installed release, and for a release
 * packaged without one.
 */
export function shippedImage(
  argv1: string | undefined = process.argv[1],
): { baseVersion: string; body: string } | null {
  const release = installedRelease(argv1);
  if (release === null) return null;
  const store = carriedStore(argv1);
  if (store !== null) return { baseVersion: release.version, body: store };
  const body = path.join(release.dir, "dist", SHIPPED_IMAGE);
  return fs.existsSync(body) ? { baseVersion: release.version, body } : null;
}

/**
 * A plan for this base release plus whatever hmr state `hmrDir` holds — the bare release
 * when it holds none. The one place a plan's version is spelled, for a packaged server's own
 * store and a checkout's image alike.
 */
export function planOver(baseVersion: string, hmrDir: string | null): PushPlan {
  let harness: string | null = null;
  if (hmrDir !== null) {
    try {
      const text = fs.readFileSync(path.join(hmrDir, "harness.json"), "utf8").trim();
      if (text !== "") harness = text;
    } catch {
      /* never pushed to: the plan is the bare release */
    }
  }
  return {
    baseVersion,
    harness,
    hmrDir: harness === null ? null : hmrDir,
    version: harness === null ? baseVersion : baseVersion + harnessSuffix(harness),
  };
}

/**
 * The installed release around the process entry — its version, and the program directory
 * that holds the entry's `dist/` — or null when this process stands on no published release.
 * Read from disk rather than from the running artifact's own build info, because a
 * hot-pushed server must still report the BASE it was installed from.
 */
export function installedRelease(
  argv1: string | undefined = process.argv[1],
): { version: string; dir: string } | null {
  if (!argv1 || path.basename(path.dirname(argv1)) !== "dist") return null;
  const parent = path.dirname(path.dirname(argv1));
  const release = (version: string | null) => (version === null ? null : { version, dir: parent });

  // Tarball install: <root>/lib/dist/<entry>.js. lib/package.json is the CLI package's own
  // manifest, and keeps naming the base release while this process runs a pushed bundle.
  if (path.basename(parent) === "lib") {
    return release(versionOfManifest(path.join(parent, "package.json")));
  }

  // Packaged desktop app: <resources>/app/dist/server.js — the app forks the server as one
  // bundled file (packages/desktop/tsup.config.ts), and asar is off, so these are real files.
  // <resources> is `resources/` beside the executable on Windows and Linux and
  // `Contents/Resources/` inside a macOS bundle, so its name is compared without case: an
  // exact match read every Mac's app as standing on no release, and refused every install.
  // The app's own manifest names the release it was published under, app and tarballs
  // shipping from one tag. A source run sits at packages/desktop rather than under
  // resources/, and is deliberately unmatched: it stands on no release a remote could fetch,
  // and builds its image from the checkout instead (checkout-image.ts).
  if (
    path.basename(parent) === "app" &&
    path.basename(path.dirname(parent)).toLowerCase() === "resources"
  ) {
    return release(versionOfManifest(path.join(parent, "package.json")));
  }
  return null;
}

/**
 * Asks the machine what it is. POSIX first, over the session — the only round trip a POSIX
 * host ever costs. A cmd.exe host has no `sh` to hold a session on, so the session dies
 * unopened and the Windows form is asked on a connection of its own. Two round trips at
 * worst, once per connect.
 */
export async function detectRemote(
  target: RemoteTarget,
  layout: RemoteLayout,
  channel?: MachineChannel,
): Promise<{ identity: RemoteIdentity } | { error: string }> {
  const conn = channel ?? connectionTo(target);
  const posix = await conn.exec(posixProbe(layout));
  const identity = parseProbeOutput(posix.stdout);
  if (identity) return { identity };
  // The session's output is merged, so ssh's own words arrive as stdout.
  const said = posix.stdout.trim();
  // ssh itself got no session — a host key, a key, a name, a route — so there is no shell to
  // ask in either dialect, and a second connection would only wait for the same refusal. The
  // transport leads such words with what they mean (ssh-session.ts); said again here only
  // when they did not come through it.
  const signIn = { password: target.password !== undefined };
  const refused = posix.code !== 0 ? sshRefusal(said, target.alias, signIn) : null;
  if (refused !== null) return { error: refused };
  const windows = await conn.oneShot(windowsProbe(layout), { timeoutMs: 30_000 });
  const identityWin = parseProbeOutput(windows.stdout);
  if (identityWin) return { identity: identityWin };
  const refusedWin =
    windows.code !== 0 ? sshFailureText(windows.stderr, target.alias, signIn) : null;
  if (refusedWin !== null) return { error: refusedWin };
  const words = said || windows.stderr.trim();
  return {
    error:
      "Could not tell what that machine is: neither the POSIX nor the Windows probe answered." +
      (words === "" ? "" : ` It said: ${words}`),
  };
}

/**
 * Fetches release `version`'s package for `target` (`linux-x64`, `darwin-arm64`…) on this
 * side: its file, or why there is none.
 */
export type CarryRelease = (
  version: string,
  target: string,
) => Promise<{ ok: true; file: string } | { ok: false; detail: string }>;

/** A scratch directory name mktemp made over there: absolute, and nothing a shell would read. */
const SCRATCH_DIR = /^\/[A-Za-z0-9._/-]+$/;

export type RemoteInstallOutcome =
  | { kind: "already-installed"; version: string; identity: RemoteIdentity }
  /**
   * The base release over there already matches; only the pushed state differs. Nothing to
   * INSTALL — this is a hot update, and the machine has a channel for it that answers
   * (machines/upgrade.ts). The caller routes it there rather than this path copying the
   * store over and restarting the process, which replaces a running server without ever
   * asking whether it can run what it was handed.
   */
  | { kind: "state-only"; identity: RemoteIdentity }
  | { kind: "installed"; output: string; identity: RemoteIdentity }
  | { kind: "failed"; step: string; detail: string };

/**
 * Installs the plan. Steps are sequential and each failure stops the run with the far side's
 * own message; the scratch directory is removed on the way out either way, since a leftover
 * script in someone's temp directory is litter we created.
 */
export async function installOnRemote(opts: {
  target: RemoteTarget;
  plan: PushPlan;
  onProgress?: (line: string) => void;
  /** Identity from an earlier probe in the same flow, to save the round trips. */
  identity?: RemoteIdentity;
  /** The hmr capability's assetsDir accessor: where a pushed bundle's assets were unpacked. */
  assets?: () => string | null;
  /** The channel to the machine; a test hands in a scripted one. */
  channel?: MachineChannel;
  /**
   * Run the installer even when the release over there already matches.
   *
   * For the case the short-circuit below gets wrong: a machine whose PROGRAM is the right
   * version and whose hmr store this server cannot reach — an empty store, or one holding a
   * build that cannot receive an update. Nothing about the versions says so, so this is asked
   * for and never inferred. The installer replicates the store on its way through, which is
   * what puts the machine back within reach.
   */
  forceInstaller?: boolean;
  /** Which installation on that machine this is: the profile's program directory and root. */
  layout: RemoteLayout;
  /**
   * The release package for a machine that cannot download it itself — fetched (or read
   * from cache) on THIS side, as a local file (machines/release-cache.ts). Absent, a POSIX
   * install is not checked for reach: the installer downloads, or fails in its own words.
   */
  carryRelease?: CarryRelease;
  /** Override for process.argv[1] when resolving a hash-matched carried store in tests. */
  argv1?: string;
}): Promise<RemoteInstallOutcome> {
  const { target, plan, layout } = opts;
  const conn = opts.channel ?? connectionTo(target);
  const say = opts.onProgress ?? (() => {});

  let identity = opts.identity;
  if (identity === undefined) {
    say("Asking what that machine is…");
    const detected = await detectRemote(target, layout, conn);
    if ("error" in detected) return { kind: "failed", step: "connect", detail: detected.error };
    identity = detected.identity;
    say(`${identity.platform}-${identity.arch}.`);
  }

  const baseCurrent =
    identity.installedVersion === plan.baseVersion && opts.forceInstaller !== true;
  const diskMatches = planMatchesHarness(plan, identity.harness);
  if (baseCurrent && diskMatches) {
    return { kind: "already-installed", version: plan.version, identity };
  }
  if (baseCurrent && identity.harness !== null) {
    // Same release, different pushed state: a hot update, not an install. Handing it over
    // as files and restarting the process would swap the code under a server that may not
    // be able to claim it — a runtime older than the pushed platform warns, falls back to
    // its packaged default, and carries on serving, so the restart looks like a success
    // from here and the machine is recorded at a version it is not running. The update
    // channel asks the machine itself and comes back with its answer, refusals included.
    //
    // Not for a machine whose store is EMPTY. Nothing this side runs there can answer — every
    // command goes through the CLI in that store (commands.ts's remotePenguin), so no update
    // channel was ever started — and a release server installed without its harness ended
    // exactly so. The store is replicated below instead, with no installer, and the install
    // restarts the server onto it.
    return { kind: "state-only", identity };
  }

  // Release tags are v-prefixed semver; a base that does not spell one cannot be pinned —
  // notably 0.0.0-hmr.* trees, which stand on no published release.
  if (
    !/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(plan.baseVersion) ||
    plan.baseVersion.startsWith("0.0.0")
  ) {
    return {
      kind: "failed",
      step: "resolve the release",
      detail: `this install's own version (${plan.baseVersion}) does not name a published release.`,
    };
  }

  // Validate and pack the HMR store BEFORE mutating the remote host (uploading a release,
  // copying install.ps1, or running install.sh), so an incomplete, drifted, or untrusted
  // sender store fails cleanly leaving the destination usable and unchanged.
  const shouldReplicate = plan.hmrDir !== null && (opts.forceInstaller === true || !diskMatches);
  let preparedHmr: { stageName: string; packed: Buffer } | null = null;
  if (shouldReplicate && plan.hmrDir !== null) {
    const stageName = `harness.json.${randomBytes(6).toString("hex")}.next`;
    try {
      const packed = await packHmrState(
        plan.hmrDir,
        plan.harness ?? undefined,
        stageName,
        opts.argv1,
      );
      preparedHmr = { stageName, packed };
    } catch (err) {
      return {
        kind: "failed",
        step: "replicate the pushed version",
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  }

  let windowsTmp: { local: string; remote: string } | null = null;
  /** A scratch directory over there holding a carried release package, removed on the way out. */
  let scratch: string | null = null;
  try {
    const output: string[] = [];
    if (!baseCurrent) {
      // The ordinary installer. Where it sits follows from what this server is: a hot-pushed
      // bundle has it among the assets published with that same version, anything else is a
      // packaged install and it is beside this module (dist/ after a build; this package's
      // tsup.config.ts copies it there).
      const installerFile = installerFileFor(identity.platform);
      const installerHome = opts.assets?.() ?? path.dirname(fileURLToPath(import.meta.url));
      let installer: Buffer;
      try {
        // Off the event loop: this read can sit on a slow or network-mounted
        // asset directory for as long as the filesystem takes, and every other
        // request this process owes a client waits with it when it is read
        // synchronously.
        installer = await fs.promises.readFile(path.join(installerHome, installerFile));
      } catch (err) {
        return {
          kind: "failed",
          step: "prepare the installer",
          detail: err instanceof Error ? err.message : String(err),
        };
      }

      say(`Installing release ${plan.baseVersion}…`);
      // Where the script ends up decides how it is invoked, so resolve that first and let the
      // command itself say whether stdin has to carry it.
      let where: Parameters<typeof runInstallScriptCommand>[1];
      if (identity.platform === "win32") {
        // A name of our own making: hex only, so it needs no quoting on either side.
        const name = `penguin-${randomBytes(6).toString("hex")}.ps1`;
        const local = path.join(os.tmpdir(), name);
        fs.writeFileSync(local, installer);
        windowsTmp = { local, remote: `%USERPROFILE%\\${name}` };
        const copy = await conn.copyTo([local], ".");
        if (copy.code !== 0) {
          return { kind: "failed", step: "copy", detail: copy.stderr.trim() || "scp failed" };
        }
        where = { platform: "win32", scriptPath: windowsTmp.remote };
      } else {
        where = { platform: identity.platform };
      }
      // Where the release comes from. The machine downloads it itself when it reaches GitHub
      // or the mirror; when it reaches neither — an air-gapped host, a network that blocks
      // both — this side fetches the package and carries it over the session, and the
      // installer installs that file (`--archive`) with no network at all.
      let release: string | { archive: string } = `v${plan.baseVersion}`;
      if (identity.platform !== "win32" && opts.carryRelease !== undefined) {
        const carried = await carryOver(
          conn,
          target,
          plan.baseVersion,
          identity,
          opts.carryRelease,
          say,
        );
        if ("failed" in carried) return { kind: "failed", ...carried.failed };
        if (carried.archive !== null) {
          scratch = carried.scratch;
          release = { archive: carried.archive };
        }
      }
      const step = runInstallScriptCommand(release, where, layout);
      // The script rides the session's stdin as a heredoc, and the far side's own progress
      // is relayed as it arrives rather than after the minutes an install can take. A Windows
      // host runs its copied script on a connection of its own (no session to ride).
      const install = step.scriptOnStdin
        ? await conn.stream(step.command, {
            input: installer,
            onLine: (line) => {
              const shown = installerLine(line);
              if (shown !== null) say(shown);
            },
          })
        : await conn.oneShot(step.command);
      if (install.code !== 0) {
        return {
          kind: "failed",
          step: "install",
          detail: installerFailure(`${install.stdout}\n${install.stderr}`),
        };
      }
      output.push(install.stdout.trim());
    }

    // Reinstall (forceInstaller) always replicates the store even when remote harness.json
    // already matches plan.harness — recovering machines whose manifest landed without its store.
    if (preparedHmr !== null) {
      say("Replicating the pushed version…");
      const { stageName, packed } = preparedHmr;
      say(`Sending it (${(packed.byteLength / 1048576).toFixed(1)} MB)…`);
      const unpack = unpackStoreCommand(identity.platform, layout, stageName);
      const sync =
        identity.platform === "win32"
          ? await conn.oneShot(unpack, { input: packed })
          : await conn.stream(unpack, { input: packed, timeoutMs: transferTimeoutMs(packed) });
      if (sync.code !== 0) {
        return {
          kind: "failed",
          step: "replicate the pushed version",
          detail:
            `${sync.stdout.trim()}\n${sync.stderr.trim()}`.trim() || `tar exited ${sync.code}`,
        };
      }
      output.push(`Pushed version replicated (${plan.version}).`);
    }

    // ASK THE MACHINE what it now has, rather than reporting what we meant to put there.
    // Every step above answers for itself — the installer exited 0, the store unpacked — and
    // none of them answers the only question that matters, which is whether the thing on
    // disk over there is now this version. An install that ran cleanly and changed nothing
    // (wrong home, a package manager that declined, a path the installer did not own) would
    // otherwise be recorded as a success at OUR version, and that record is what
    // syncOutOfDate filters on: the machine is then excluded from the very sweep that would
    // have tried again. A false success here does not just mislead, it seals itself in.
    say("Checking what it ended up with…");
    const after = await detectRemote(target, layout, conn);
    if ("error" in after) {
      return {
        kind: "failed",
        step: "verify the install",
        detail: `the install ran, but the machine could not be asked what it now has: ${after.error}`,
      };
    }
    if (after.identity.installedVersion !== plan.baseVersion) {
      return {
        kind: "failed",
        step: "verify the install",
        detail:
          `the install reported success, but the machine still has ` +
          `${after.identity.installedVersion ?? "no install"} where ${plan.baseVersion} was expected.`,
      };
    }
    // The base is only half of what gets recorded. A plan carrying a pushed state is recorded
    // at `plan.version`, which is the base plus that state's content sha — so a store whose
    // unpack exited 0 without landing (a partial tarball, a data root somewhere else, a
    // harness.json the far side could not replace) would seal the machine in at a version it
    // is not running. This is the comparison the entry gate above already makes; the machine
    // has to still make it true afterwards. Scoped to a plan that HAD a pushed state: a
    // base-only install neither carries nor removes one, and must not be failed for a remote
    // hmr directory it was never asked to touch.
    if (plan.hmrDir !== null && !sameBuild(after.identity.harness, plan.harness)) {
      return {
        kind: "failed",
        step: "verify the install",
        detail:
          "the install reported success, but the pushed version is not what the machine ended " +
          `up with: it reports ${after.identity.harness === null ? "no pushed state" : "a different one"}.`,
      };
    }

    return { kind: "installed", output: output.join("\n").trim(), identity: after.identity };
  } finally {
    // Nothing else to clean on a POSIX remote: the installer was never a file there. A
    // Windows one deletes its own copy as part of the install command; this is the local
    // original.
    if (windowsTmp !== null) fs.rmSync(windowsTmp.local, { force: true });
    if (scratch !== null) await conn.exec(`rm -rf "${scratch}"`);
  }
}

/**
 * Settles where a POSIX machine's release comes from: nothing to carry when it reaches a
 * source (`archive: null`), a refusal when both sources answered and neither has the release,
 * else the package fetched here and sent into a scratch directory there.
 */
async function carryOver(
  conn: MachineChannel,
  target: RemoteTarget,
  version: string,
  identity: RemoteIdentity,
  carryRelease: CarryRelease,
  say: (line: string) => void,
): Promise<
  | { archive: null }
  | { archive: string; scratch: string }
  | { failed: { step: string; detail: string } }
> {
  const platform = `${identity.platform}-${identity.arch}`;
  const asked = await conn.exec(releaseReachCommand(version));
  const reach = parseReleaseReach(asked.stdout);
  if (reach.oss === "ok" || reach.github === "ok") return { archive: null };
  if (reach.oss === "missing" && reach.github === "missing") {
    return {
      failed: {
        step: "download the release",
        detail:
          `release v${version} has no ${platform} package on GitHub or the mirror — it is not ` +
          `published (yet). A source checkout installs the release its VERSION names.`,
      },
    };
  }
  say(
    `${target.alias} cannot reach GitHub or the release mirror; fetching release ${version} ` +
      `for ${platform} here to send it over ssh…`,
  );
  const fetched = await carryRelease(version, platform);
  if (!fetched.ok) {
    return {
      failed: {
        step: "download the release",
        detail:
          `${target.alias} cannot reach GitHub or the release mirror, and this computer could ` +
          `not fetch release ${version} for it either: ${fetched.detail}`,
      },
    };
  }
  const made = await conn.exec(`mktemp -d "\${TMPDIR:-/tmp}/penguin-release.XXXXXX"`);
  const scratch = made.stdout.trim().split("\n").pop()?.trim() ?? "";
  if (made.code !== 0 || !SCRATCH_DIR.test(scratch)) {
    return {
      failed: {
        step: "send the release",
        detail: `could not make a scratch directory there: ${made.stdout.trim() || "mktemp said nothing"}`,
      },
    };
  }
  const bytes = await fs.promises.readFile(fetched.file);
  const archive = `${scratch}/${path.basename(fetched.file)}`;
  say(`Sending release ${version} (${(bytes.byteLength / 1048576).toFixed(1)} MB)…`);
  const sent = await conn.stream(`cat > "${archive}"`, {
    input: bytes,
    timeoutMs: transferTimeoutMs(bytes),
  });
  if (sent.code !== 0) {
    await conn.exec(`rm -rf "${scratch}"`);
    return {
      failed: {
        step: "send the release",
        detail: sent.stdout.trim() || `the copy exited ${sent.code}`,
      },
    };
  }
  return { archive, scratch };
}
