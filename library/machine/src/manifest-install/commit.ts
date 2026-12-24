/**
 * Atomic install-dir swap & Home activation transaction (`library/machine`, one-way: no server import).
 * Holds `<home>/server.owner` across the entire directory swap and `layCarriedStore` commit.
 */
import { randomUUID } from "node:crypto";
import fs, { existsSync } from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import {
  liveServerLock,
  readServerLock,
  serverLockPath,
  type ServerLock,
} from "@prismshadow/penguin-library-cli/server-lock";
import { layCarriedStore } from "../carried-store.js";
import { INSTALL_DIRS, lstatOrNull } from "./download.js";

const require = createRequire(import.meta.url);

async function acquireHomeOwner(
  root: string,
): Promise<{ ok: true; release(): void } | { ok: false; existing: ServerLock | null }> {
  fs.mkdirSync(root, { recursive: true });
  const fd = fs.openSync(path.join(root, "server.owner"), "a+");
  let held = false;
  try {
    const { tryLock } = require("fs-native-extensions") as { tryLock(fd: number): boolean };
    if (!tryLock(fd)) return { ok: false, existing: readServerLock(root) };
    const legacy = await liveServerLock(root);
    if (legacy !== null) return { ok: false, existing: legacy };
    fs.rmSync(serverLockPath(root), { force: true });
    held = true;
  } finally {
    if (!held) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
  return {
    ok: true,
    release() {
      try {
        fs.closeSync(fd);
      } catch {}
    },
  };
}

/** True when `home` is absent or an empty non-symlink directory (optionally ignoring own lock files). */
export async function isPristineEmptyHome(home: string, allowOwnLock = false): Promise<boolean> {
  const st = await lstatOrNull(home);
  if (!st) return true;
  if (st.isSymbolicLink() || !st.isDirectory()) return false;
  return (await fsp.readdir(home)).every(
    (name) => allowOwnLock && (name === "server.owner" || name === "server.lock"),
  );
}

/** Atomically links `<binLink>` -> `<installDir>/bin/penguin` when the CLI wrapper exists. */
export async function updateBinLink(installDir: string, binLink?: string): Promise<void> {
  if (!binLink) return;
  const target = path.join(installDir, "bin", "penguin");
  if (!existsSync(target)) return;
  try {
    await fsp.mkdir(path.dirname(binLink), { recursive: true });
    const tmp = `${binLink}.new-${randomUUID()}`;
    await fsp.symlink(target, tmp);
    await fsp.rename(tmp, binLink);
  } catch (error) {
    console.warn(`Installed, but could not update ${binLink}: ${String(error)}`);
  }
}

/**
 * Activates `<installDir>/lib/dist/hmr` into `<home>/hmr` while caller already holds `<home>/server.owner`,
 * marks and cleans `<journalDir>`, and updates `<binLink>`.
 */
export async function activateInstalledHome(options: {
  installDir: string;
  home: string;
  journalDir?: string;
  binLink?: string;
}): Promise<void> {
  const carried = path.join(options.installDir, "lib", "dist", "hmr");
  if (await lstatOrNull(carried)) {
    await layCarriedStore(carried, path.join(path.resolve(options.home), "hmr"), {
      activation: randomUUID(),
    });
  }
  if (options.journalDir) {
    await fsp
      .writeFile(path.join(options.journalDir, ".committed"), "1\n", { flag: "wx", flush: true })
      .catch(() => {});
    await fsp.rm(options.journalDir, { recursive: true, force: true }).catch(() => {});
  }
  await updateBinLink(options.installDir, options.binLink);
}

/**
 * Atomically replaces `<installDir>/{bin,lib,web,node}` from `<stageRoot>` and activates
 * `<installDir>/lib/dist/hmr` into `<home>/hmr` under one `<home>/server.owner` lock.
 */
export async function commitReleaseInstall(options: {
  stageRoot: string;
  installDir: string;
  home: string;
  binLink?: string;
}): Promise<void> {
  const dest = path.resolve(options.installDir);
  const stage = path.resolve(options.stageRoot);
  const homeDir = path.resolve(options.home);

  const claim = await acquireHomeOwner(homeDir);
  if (!claim.ok) {
    const info = claim.existing ? ` (pid ${claim.existing.pid}, port ${claim.existing.port})` : "";
    throw new Error(
      `Home ${homeDir} is in use by a live PenguinHarness server${info}; stop it and retry.`,
    );
  }

  const oldDir = path.join(dest, `.old.${process.pid}`);
  const movedOld: string[] = [];
  const movedNew: string[] = [];
  let committed = false;

  try {
    await fsp.mkdir(dest, { recursive: true });
    await fsp.rm(oldDir, { recursive: true, force: true });
    await fsp.mkdir(oldDir, { mode: 0o755 });

    for (const d of INSTALL_DIRS) {
      const dst = path.join(dest, d);
      const src = path.join(stage, d);
      if (await lstatOrNull(dst)) {
        await fsp.rename(dst, path.join(oldDir, d));
        movedOld.push(d);
      }
      if (await lstatOrNull(src)) {
        await fsp.appendFile(path.join(oldDir, ".swap-journal"), `${d}\n`);
        await fsp.rename(src, dst);
        movedNew.push(d);
      }
    }

    await activateInstalledHome({
      installDir: dest,
      home: homeDir,
      journalDir: oldDir,
      binLink: options.binLink,
    });
    committed = true;
  } catch (err) {
    if (!committed) {
      for (const d of movedNew) {
        await fsp.rm(path.join(dest, d), { recursive: true, force: true }).catch(() => {});
      }
      for (const d of movedOld) {
        await fsp.rename(path.join(oldDir, d), path.join(dest, d)).catch(() => {});
      }
      await fsp.rm(oldDir, { recursive: true, force: true }).catch(() => {});
    }
    throw err;
  } finally {
    claim.release();
  }
}
