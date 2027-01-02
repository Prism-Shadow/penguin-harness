import { constants as fsConstants, existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import * as tar from "tar";
import { packageEntry } from "@prismshadow/penguin-core/plugin-host";
import {
  ARCHIVES_DIR,
  ensurePrefix,
  installedPackageDir,
  isBuiltinArchiveSpec,
  PluginInstallError,
  pluginsPrefix,
  prefixDependencies,
  pruneArchives,
  STAGING_DIR,
  withPrefixLock,
} from "./install.js";
import { entryStamp, resolvePluginPackage, type PluginBase } from "./loader.js";
import { placePackage, renameEventually } from "./prefix-place.js";
import { atomicWriteFile } from "@prismshadow/penguin-core";
import { randomUUID } from "node:crypto";

const PACK_MTIME = new Date("1985-10-26T08:15:00.000Z");
const MAX_BUILTIN_ARCHIVE_CACHE = 64;
const builtinArchiveCache = new Map<string, Buffer>();

/**
 * Recursive copy with symlink dereferencing that avoids `fs.cp`'s per-entry overhead.
 * Uses `COPYFILE_FICLONE` so copy-on-write filesystems clone instantaneously while
 * falling back to a regular copy everywhere else.
 */
async function copyDirDereference(src: string, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  await Promise.all(
    entries.map(async (entry) => {
      const srcPath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);
      if (entry.isDirectory()) {
        await copyDirDereference(srcPath, destPath);
      } else if (entry.isSymbolicLink()) {
        const target = await fs.stat(srcPath);
        if (target.isDirectory()) {
          await copyDirDereference(srcPath, destPath);
        } else {
          await fs.copyFile(srcPath, destPath, fsConstants.COPYFILE_FICLONE);
        }
      } else {
        await fs.copyFile(srcPath, destPath, fsConstants.COPYFILE_FICLONE);
      }
    }),
  );
}

export async function installBuiltinPackage(
  root: string,
  name: string,
  sourceDir: string,
  options: { required?: boolean } = {},
): Promise<void> {
  const prefix = pluginsPrefix(root);
  const destDir = installedPackageDir(prefix, name);
  return withPrefixLock(prefix, async () => {
    const existingSpec = (await prefixDependencies(prefix))[name];
    const hasDir = existsSync(destDir);
    if (existingSpec !== undefined && !isBuiltinArchiveSpec(existingSpec)) {
      if (options.required) {
        throw new Error(
          `Required plugin '${name}' conflicts with an operator installation. Remove the installed package before upgrading.`,
        );
      }
      return;
    }

    // A dev build may overwrite the entry without replacing the package directory.
    const manifest = await fs.stat(path.join(sourceDir, "package.json"), { bigint: true });
    const folder = await fs.stat(sourceDir, { bigint: true });
    const entry = packageEntry(sourceDir);
    const stamp = entry && entryStamp(entry);
    const table = entryStamp(path.join(sourceDir, "ifaces.json"));
    const slug = name.replaceAll("/", "-");
    const archive = `builtin-${slug}-${manifest.ctimeNs}-${folder.ctimeNs}-${stamp}-${table}.tgz`;
    const spec = `file:${ARCHIVES_DIR}/${archive}`;
    if (hasDir && existingSpec === spec && existsSync(path.join(prefix, ARCHIVES_DIR, archive))) {
      return;
    }

    const prevEntry = hasDir ? packageEntry(destDir) : null;
    const prevStamp = prevEntry !== null ? entryStamp(prevEntry) : null;

    await placePackage(
      root,
      name,
      async (staged) => {
        await copyDirDereference(sourceDir, staged);
      },
      spec,
      {
        beforeSwap: async (staged) => {
          const archivesDir = path.join(prefix, ARCHIVES_DIR);
          const archivePath = path.join(archivesDir, archive);
          const cacheKey = `${sourceDir}\0${archive}`;
          await fs.mkdir(archivesDir, { recursive: true });
          const cached = builtinArchiveCache.get(cacheKey);
          if (cached !== undefined) {
            await fs.writeFile(archivePath, cached);
            return;
          }
          await tar.c(
            {
              gzip: { level: 1 },
              cwd: path.dirname(staged),
              file: archivePath,
              portable: true,
              mtime: PACK_MTIME,
            },
            [path.basename(staged)],
          );
          if (builtinArchiveCache.size >= MAX_BUILTIN_ARCHIVE_CACHE) {
            const oldest = builtinArchiveCache.keys().next().value;
            if (oldest !== undefined) builtinArchiveCache.delete(oldest);
          }
          builtinArchiveCache.set(cacheKey, await fs.readFile(archivePath));
        },
      },
    );

    if (prevStamp !== null) {
      const nextEntry = packageEntry(destDir);
      const nextStamp = nextEntry !== null ? entryStamp(nextEntry) : null;
      if (nextEntry !== null && nextStamp !== null && nextStamp <= prevStamp) {
        const bumped = (prevStamp + 10) / 1000;
        await fs.utimes(nextEntry, bumped, bumped).catch(() => {});
      }
    }
  });
}

export async function installBuiltinPackages(
  root: string,
  entries: ReadonlyArray<{ name: string; sourceDir: string }>,
  options: { required?: boolean } = {},
): Promise<void> {
  if (entries.length === 0) return;
  const prefix = pluginsPrefix(root);
  await withPrefixLock(prefix, async () => {
    await ensurePrefix(root);
    const manifestPath = path.join(prefix, "package.json");
    const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8")) as Record<string, unknown>;
    const deps = { ...((manifest.dependencies as Record<string, string> | undefined) ?? {}) };
    const archivesDir = path.join(prefix, ARCHIVES_DIR);
    await fs.mkdir(archivesDir, { recursive: true });
    const destParentsReady = new Map<string, Promise<void>>();
    const ensureDestParent = (dir: string): Promise<void> => {
      let pending = destParentsReady.get(dir);
      if (pending === undefined) {
        pending = fs.mkdir(dir, { recursive: true }).then(() => undefined);
        destParentsReady.set(dir, pending);
      }
      return pending;
    };
    let manifestDirty = false;

    const results = await Promise.allSettled(
      entries.map(async ({ name, sourceDir }) => {
        const destDir = installedPackageDir(prefix, name);
        const existingSpec = deps[name];
        const hasDir = existsSync(destDir);
        if (existingSpec !== undefined && !isBuiltinArchiveSpec(existingSpec)) {
          if (options.required) {
            throw new PluginInstallError(
              `Required plugin '${name}' conflicts with an operator installation. Remove the installed package before upgrading.`,
            );
          }
          return null;
        }

        const [manifestStat, folderStat] = await Promise.all([
          fs.stat(path.join(sourceDir, "package.json"), { bigint: true }),
          fs.stat(sourceDir, { bigint: true }),
        ]);
        const entry = packageEntry(sourceDir);
        const stamp = entry && entryStamp(entry);
        const table = entryStamp(path.join(sourceDir, "ifaces.json"));
        const slug = name.replaceAll("/", "-");
        const archive = `builtin-${slug}-${manifestStat.ctimeNs}-${folderStat.ctimeNs}-${stamp}-${table}.tgz`;
        const spec = `file:${ARCHIVES_DIR}/${archive}`;
        const archivePath = path.join(archivesDir, archive);
        if (hasDir && existingSpec === spec && existsSync(archivePath)) {
          return null;
        }

        const prevEntry = hasDir ? packageEntry(destDir) : null;
        const prevStamp = prevEntry !== null ? entryStamp(prevEntry) : null;
        const work = path.join(prefix, STAGING_DIR, randomUUID());
        const staged = path.join(work, "package");
        const aside = path.join(work, "previous");
        try {
          const cacheKey = `${sourceDir}\0${archive}`;
          const cached = builtinArchiveCache.get(cacheKey);
          const copyTask = copyDirDereference(sourceDir, staged);
          const destParentTask = ensureDestParent(path.dirname(destDir));
          if (cached !== undefined) {
            await Promise.all([copyTask, fs.writeFile(archivePath, cached), destParentTask]);
          } else {
            await copyTask;
            await tar.c(
              {
                gzip: { level: 1 },
                cwd: path.dirname(staged),
                file: archivePath,
                portable: true,
                mtime: PACK_MTIME,
              },
              [path.basename(staged)],
            );
            if (builtinArchiveCache.size >= MAX_BUILTIN_ARCHIVE_CACHE) {
              const oldest = builtinArchiveCache.keys().next().value;
              if (oldest !== undefined) builtinArchiveCache.delete(oldest);
            }
            const [archiveBytes] = await Promise.all([fs.readFile(archivePath), destParentTask]);
            builtinArchiveCache.set(cacheKey, archiveBytes);
          }
          if (hasDir) await renameEventually(destDir, aside);
          await renameEventually(staged, destDir);
          if (prevStamp !== null) {
            const nextEntry = packageEntry(destDir);
            const nextStamp = nextEntry !== null ? entryStamp(nextEntry) : null;
            if (nextEntry !== null && nextStamp !== null && nextStamp <= prevStamp) {
              const bumped = (prevStamp + 10) / 1000;
              await fs.utimes(nextEntry, bumped, bumped).catch(() => {});
            }
          }
          return [name, spec] as const;
        } finally {
          await fs.rm(work, { recursive: true, force: true }).catch(() => undefined);
        }
      }),
    );

    const rejected = results.find((r) => r.status === "rejected");
    for (const r of results) {
      if (r.status === "fulfilled" && r.value !== null) {
        deps[r.value[0]] = r.value[1];
        manifestDirty = true;
      }
    }
    if (manifestDirty) {
      const next = {
        ...manifest,
        dependencies: Object.fromEntries(
          Object.entries(deps).sort(([a], [b]) => a.localeCompare(b, "en")),
        ),
      };
      await atomicWriteFile(manifestPath, `${JSON.stringify(next, null, 2)}\n`);
      await fs.rm(path.join(prefix, "node_modules", ".package-lock.json"), { force: true });
      await pruneArchives(prefix);
    }
    await fs.rmdir(path.join(prefix, STAGING_DIR)).catch(() => undefined);
    if (rejected !== undefined) throw rejected.reason;
  });
}

export async function installActiveBuiltins(
  root: string,
  specifiers: readonly string[],
  builtinBases: readonly PluginBase[],
): Promise<void> {
  const onlyBuiltins = builtinBases.filter((b) => b.builtin);
  if (onlyBuiltins.length === 0 || specifiers.length === 0) return;
  for (const name of specifiers) {
    const found = resolvePluginPackage(name, onlyBuiltins);
    if (found === null) continue;
    await installBuiltinPackage(root, name, found.dir);
  }
}
