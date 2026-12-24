/**
 * Reconcile the program's carried store with the data root it serves.
 *
 * Design boundary: one server per data root, and the carried image follows
 * whatever package started last — downgrades are allowed. The image id is a
 * content hash, so it proves identity, not recency; no version ordering is
 * applied here. The same-port cold-start race is closed by starting the
 * reconciliation after listen() holds the root lock; sharing a root between
 * servers on different ports is unsupported (single-writer data breaks first).
 */
import fs from "node:fs";
import path from "node:path";
import { readHarnessMeta } from "./harness-meta.js";
import { acquireRootOwner, type ServerLock } from "./lock.js";
import {
  carriedStoreComplete,
  carriedStorePointers,
  layCarriedStore,
  readCarriedStore,
} from "@prismshadow/penguin-library-machine/carried-store";
import type { CarriedSource } from "@prismshadow/penguin-library-machine/carried-store";
export { carriedStore as carriedBody } from "@prismshadow/penguin-library-machine/install-server";

export type SyncOutcome =
  | { kind: "copied"; source: CarriedSource }
  | { kind: "current" }
  | { kind: "kept"; reason: "pushed" | "existing" | "unreadable-record" | "unreadable-body" }
  | { kind: "absent"; reason: "no-body" }
  | { kind: "failed"; detail: string };

export type ActivateOutcome =
  | { kind: "activated"; source: CarriedSource }
  | { kind: "busy"; existing: ServerLock | null }
  | { kind: "absent"; reason: "no-body" }
  | { kind: "failed"; detail: string };

/** Ordinary launch seeds an empty Home once, repairs missing files of the same image, and never switches to a different release. */
export async function syncCarriedImage(root: string, dir: string | null): Promise<SyncOutcome> {
  if (dir === null || !fs.existsSync(dir)) return { kind: "absent", reason: "no-body" };
  let source: CarriedSource;
  let libraries: string | null;
  try {
    ({ source, libraries } = await readCarriedStore(dir));
  } catch {
    return { kind: "kept", reason: "unreadable-body" };
  }
  const meta = await readHarnessMeta(root);
  if (meta.kind === "broken") return { kind: "kept", reason: "unreadable-record" };
  if (meta.kind === "none" && fs.existsSync(path.join(root, "hmr", "harness.json"))) {
    const raw = fs.readFileSync(path.join(root, "hmr", "harness.json"), "utf8").trim();
    if (raw !== "{}") return { kind: "kept", reason: "unreadable-record" };
  }
  let repair = false;
  if (meta.kind === "meta") {
    const marked = meta.manifest.source as Partial<CarriedSource> | undefined;
    if (marked?.channel !== "shipped-image") return { kind: "kept", reason: "pushed" };
    if (marked.image !== source.image) return { kind: "kept", reason: "existing" };
    const prefix = `store/carried/${source.image}/`;
    const pointers = [
      ...carriedStorePointers(meta.manifest),
      ...(libraries && meta.manifest.assets?.dir
        ? [`${meta.manifest.assets.dir}/plugins/app-plugins/package.json`]
        : []),
    ];
    const outside = pointers.find((value) => !value.startsWith(prefix));
    const complete = outside
      ? { ok: false as const, reason: `invalid carried store pointer: ${outside}` }
      : await carriedStoreComplete(
          path.join(root, "hmr", "store", "carried", source.image),
          pointers.map((value) => value.slice(prefix.length)),
        );
    if (complete.ok) return { kind: "current" };
    repair = true;
  }
  try {
    await layCarriedStore(dir, path.join(root, "hmr"), { repair });
    return { kind: "copied", source };
  } catch (err) {
    return { kind: "failed", detail: err instanceof Error ? err.message : String(err) };
  }
}

/** Explicit carried-image activation onto a stopped Home, serialized on `<root>/server.owner`. */
export async function activateCarriedImage(
  root: string,
  dir: string | null,
  options?: { activation?: string },
): Promise<ActivateOutcome> {
  const home = path.resolve(root);
  if (dir === null || !fs.existsSync(dir)) return { kind: "absent", reason: "no-body" };
  const claim = await acquireRootOwner(home);
  if (!claim.ok) return { kind: "busy", existing: claim.existing };
  try {
    const source = await layCarriedStore(dir, path.join(home, "hmr"), options);
    return { kind: "activated", source };
  } catch (err) {
    return { kind: "failed", detail: err instanceof Error ? err.message : String(err) };
  } finally {
    try {
      claim.owner.release();
    } catch {
      // Best-effort unlock.
    }
  }
}
