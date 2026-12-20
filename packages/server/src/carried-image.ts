/**
 * Unified Home active selection (`<root>/hmr`): one authoritative selection per Home.
 *
 * - Ordinary launch (`syncCarriedImage`): seeds an empty Home once, keeps any valid existing
 *   selection regardless of carrier, and fails closed on broken or symlinked storage.
 * - Explicit activation (`activateCarriedImage` / `runCarriedImageCli`): single TS authority
 *   invoked by `install.sh --manifest` with bundled Node via `dist/carried-image.js`, serialized
 *   on `<root>/server.owner` (`acquireRootOwner`) and backed by `layCarriedStore`.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { Manifest } from "@prismshadow/penguin-hmr/manifest";
import {
  assertNoSymlinkChain,
  CarriedStoreInvalidError,
  carriedStorePointers,
  layCarriedStore,
  readCarriedStore,
  validateCarriedSelection,
  type CarriedSource,
  type ValidationResult,
} from "@prismshadow/penguin-library-machine/carried-store";
import { acquireRootOwner, type RootOwner, type ServerLock } from "./lock.js";
export { carriedStore as carriedBody } from "@prismshadow/penguin-library-machine/install-server";

export type SyncOutcome =
  | { kind: "copied"; source: CarriedSource }
  | { kind: "kept"; reason: "existing" | "unreadable-body" }
  | { kind: "broken"; reason: string }
  | { kind: "absent"; reason: "no-body" }
  | { kind: "failed"; detail: string };

export type ActivateOutcome =
  | { kind: "activated"; source: CarriedSource }
  | { kind: "busy"; existing: ServerLock | null }
  | { kind: "broken"; reason: string }
  | { kind: "absent"; reason: "no-body" }
  | { kind: "failed"; detail: string };

/** Exit code from `verify-committed` when Home has not committed the target carried image. */
export const CLI_EXIT_UNCOMMITTED = 10;

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function assertSafeHomePaths(
  normalizedRoot: string,
  includeLocks: boolean,
): Promise<ValidationResult> {
  const checks: Array<[readonly string[], "file" | "dir"]> = [
    [["hmr", "harness.json"], "file"],
    [["hmr", "store", "carried"], "dir"],
  ];
  if (includeLocks) {
    checks.unshift([["server.owner"], "file"], [["server.lock"], "file"]);
  }
  for (const [chain, leafKind] of checks) {
    const check = await assertNoSymlinkChain(normalizedRoot, chain, leafKind);
    if (!check.ok) return check;
  }
  return { ok: true };
}

type ActiveSelection = { kind: "none" } | { kind: "existing" } | { kind: "broken"; reason: string };

async function inspectActiveSelection(normalizedRoot: string): Promise<ActiveSelection> {
  const homeSafe = await assertSafeHomePaths(normalizedRoot, false);
  if (!homeSafe.ok) return { kind: "broken", reason: homeSafe.reason };
  const hmrDir = path.join(normalizedRoot, "hmr");
  const file = path.join(hmrDir, "harness.json");
  let raw: string;
  try {
    raw = await fsp.readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { kind: "none" };
    return { kind: "broken", reason: `${file} could not be read: ${errMsg(err)}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { kind: "broken", reason: `${file} is not readable JSON: ${errMsg(err)}` };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { kind: "broken", reason: `${file} must be a JSON object` };
  }
  const obj = parsed as Record<string, unknown>;
  if (
    obj.platform === undefined &&
    obj.cli === undefined &&
    obj.web === undefined &&
    obj.assets === undefined
  ) {
    return { kind: "none" };
  }
  const valid = await validateCarriedSelection(hmrDir, parsed);
  return valid.ok ? { kind: "existing" } : { kind: "broken", reason: valid.reason };
}

/** Ordinary launch reconciliation: keep valid selection, seed empty Home once, fail closed on broken/linked state. */
export async function syncCarriedImage(root: string, dir: string | null): Promise<SyncOutcome> {
  const normalizedRoot = path.resolve(root);
  const existing = await inspectActiveSelection(normalizedRoot);
  if (existing.kind === "broken") return existing;
  if (existing.kind === "existing") return { kind: "kept", reason: "existing" };

  if (dir === null || !fs.existsSync(dir)) return { kind: "absent", reason: "no-body" };
  try {
    await readCarriedStore(dir);
  } catch {
    return { kind: "kept", reason: "unreadable-body" };
  }
  try {
    const source = await layCarriedStore(dir, path.join(normalizedRoot, "hmr"));
    return { kind: "copied", source };
  } catch (err) {
    if (err instanceof CarriedStoreInvalidError) return { kind: "broken", reason: err.message };
    return { kind: "failed", detail: errMsg(err) };
  }
}

async function runCarriedActivation(
  root: string,
  dir: string | null,
  dryRun: boolean,
  options?: { commitMarker?: string; activation?: string },
): Promise<ActivateOutcome> {
  const normalizedRoot = path.resolve(root);
  const homeSafe = await assertSafeHomePaths(normalizedRoot, true);
  if (!homeSafe.ok) return { kind: "broken", reason: homeSafe.reason };
  if (dir === null) return { kind: "absent", reason: "no-body" };
  const resolvedDir = path.resolve(dir);
  try {
    await fsp.lstat(resolvedDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return { kind: "absent", reason: "no-body" };
    }
    return { kind: "broken", reason: `carried store could not be inspected: ${errMsg(err)}` };
  }

  // Preflight probes lock ownership only if lock files exist so an unused Home stays untouched.
  const shouldLock =
    !dryRun ||
    fs.existsSync(path.join(normalizedRoot, "server.owner")) ||
    fs.existsSync(path.join(normalizedRoot, "server.lock"));
  let owner: RootOwner | null = null;
  if (shouldLock) {
    let lock: Awaited<ReturnType<typeof acquireRootOwner>>;
    try {
      lock = await acquireRootOwner(normalizedRoot);
    } catch (err) {
      return { kind: "failed", detail: errMsg(err) };
    }
    if (!lock.ok) return { kind: "busy", existing: lock.existing };
    owner = lock.owner;
  }

  try {
    if (owner) {
      const lockedSafe = await assertSafeHomePaths(normalizedRoot, true);
      if (!lockedSafe.ok) return { kind: "broken", reason: lockedSafe.reason };
    }
    const layOptions =
      dryRun || options?.activation
        ? {
            ...(options?.activation ? { activation: options.activation } : {}),
            ...(dryRun ? { dryRun: true } : {}),
          }
        : undefined;
    const source = await layCarriedStore(resolvedDir, path.join(normalizedRoot, "hmr"), layOptions);
    if (!dryRun && options?.commitMarker) {
      await fsp.writeFile(options.commitMarker, "1\n", { flag: "wx", flush: true }).catch(() => {});
    }
    return { kind: "activated", source };
  } catch (err) {
    if (err instanceof CarriedStoreInvalidError) return { kind: "broken", reason: err.message };
    return { kind: "failed", detail: errMsg(err) };
  } finally {
    try {
      owner?.release();
    } catch {}
  }
}

/**
 * Explicit carried-image activation onto a stopped Home: checks Home path safety before opening
 * `server.owner`, acquires exclusive root ownership, and delegates staged validation and the single
 * atomic `harness.json` rename to `layCarriedStore`.
 */
export function activateCarriedImage(
  root: string,
  dir: string | null,
  options?: { commitMarker?: string; activation?: string },
): Promise<ActivateOutcome> {
  return runCarriedActivation(root, dir, false, options);
}

/** Restart-verifiable commit check: reports whether `<root>/hmr/harness.json` committed this install. */
type VerifyCommitted =
  { kind: "committed" } | { kind: "uncommitted" } | { kind: "broken"; reason: string };

async function verifyCommittedCarriedImage(
  root: string,
  dir: string,
  expectedActivation: string,
): Promise<VerifyCommitted> {
  if (!expectedActivation) {
    return { kind: "broken", reason: "activation id is required for verify-committed" };
  }
  const normalizedRoot = path.resolve(root);
  const harnessSafe = await assertNoSymlinkChain(normalizedRoot, ["hmr", "harness.json"], "file");
  if (!harnessSafe.ok) return { kind: "broken", reason: harnessSafe.reason };

  let expected: CarriedSource;
  try {
    ({ source: expected } = await readCarriedStore(path.resolve(dir)));
  } catch (err) {
    return { kind: "broken", reason: `installed carried store could not be read: ${errMsg(err)}` };
  }

  const hmrDir = path.join(normalizedRoot, "hmr");
  const file = path.join(hmrDir, "harness.json");
  let raw: string;
  try {
    raw = await fsp.readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { kind: "uncommitted" };
    return { kind: "broken", reason: `${file} could not be read: ${errMsg(err)}` };
  }

  // Match this activation receipt before validating storage pointers so an old broken or
  // symlinked selection does not turn a pre-rename failure into indeterminate.
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { kind: "uncommitted" };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { kind: "uncommitted" };
  }

  const manifest = parsed as Manifest;
  const receipt = manifest.installActivation as { image?: unknown; id?: unknown } | undefined;
  if (
    typeof receipt !== "object" ||
    receipt === null ||
    receipt.image !== expected.image ||
    receipt.id !== expectedActivation
  ) {
    return { kind: "uncommitted" };
  }

  const marked = manifest.source as Partial<CarriedSource> | undefined;
  if (marked?.channel === "shipped-image") {
    const prefix = `store/carried/${expected.image}/`;
    const pointers = carriedStorePointers(manifest);
    if (
      marked.image !== expected.image ||
      pointers.length < 3 ||
      !pointers.every((p) => typeof p === "string" && p.startsWith(prefix))
    ) {
      return {
        kind: "broken",
        reason: `${file} pointers do not match carried image ${expected.image}`,
      };
    }
  }
  const storeSafe = await assertSafeHomePaths(normalizedRoot, false);
  if (!storeSafe.ok) return { kind: "broken", reason: storeSafe.reason };
  const valid = await validateCarriedSelection(hmrDir, manifest);
  return valid.ok ? { kind: "committed" } : { kind: "broken", reason: valid.reason };
}

/** Internal CLI runner invoked by `install.sh --manifest` with bundled Node via `dist/carried-image.js`. */
export async function runCarriedImageCli(argv: readonly string[]): Promise<number> {
  const [cmd, rawRoot, rawDir, arg3, arg4] = argv;
  if (cmd === "verify-committed") {
    if (argv.length !== 4 || !rawRoot || !rawDir || !arg3) {
      console.error(
        "error: usage: carried-image verify-committed <home-dir> <carried-store-dir> <activation-id>",
      );
      return 1;
    }
    const verified = await verifyCommittedCarriedImage(rawRoot, rawDir, arg3);
    if (verified.kind === "committed") return 0;
    if (verified.kind === "uncommitted") return CLI_EXIT_UNCOMMITTED;
    console.error(`error: ${verified.reason}`);
    return 1;
  }

  const okActivate =
    argv.length === 3 ||
    (argv.length === 4 && Boolean(arg3)) ||
    (argv.length === 5 && Boolean(arg3) && Boolean(arg4));
  const validArgs = (cmd === "check" && argv.length === 3) || (cmd === "activate" && okActivate);
  if (!validArgs || !rawRoot || !rawDir) {
    console.error(
      "error: usage: carried-image <check|activate> <home-dir> <carried-store-dir> [commit-marker] [activation-id]",
    );
    return 1;
  }
  const actOptions = arg3 || arg4 ? { commitMarker: arg3, activation: arg4 } : undefined;
  const outcome =
    cmd === "check"
      ? await runCarriedActivation(rawRoot, rawDir, true)
      : await activateCarriedImage(rawRoot, rawDir, actOptions);

  if (outcome.kind === "activated") return 0;
  if (outcome.kind === "busy") {
    const info = outcome.existing
      ? ` (pid ${outcome.existing.pid}, port ${outcome.existing.port})`
      : "";
    console.error(
      `error: Home ${path.resolve(rawRoot)} is in use by a live PenguinHarness server or another install${info}; stop it and retry.`,
    );
    return 1;
  }
  if (outcome.kind === "absent") {
    console.error(`error: staged release is missing carried store at ${path.resolve(rawDir)}`);
    return 1;
  }
  console.error(`error: ${outcome.kind === "broken" ? outcome.reason : outcome.detail}`);
  return 1;
}
