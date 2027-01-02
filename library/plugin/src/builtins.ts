import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import * as tar from "tar";
import { packageEntry } from "@prismshadow/penguin-core/plugin-host";
import {
  ARCHIVES_DIR,
  installedPackageDir,
  isBuiltinArchiveSpec,
  pluginsPrefix,
  prefixDependencies,
  withPrefixLock,
} from "./install.js";
import { entryStamp, resolvePluginPackage, type PluginBase } from "./loader.js";
import { placePackage } from "./prefix-place.js";

const PACK_MTIME = new Date("1985-10-26T08:15:00.000Z");
export interface BuiltinInstallItem {
  readonly name: string;
  readonly sourceDir: string;
  readonly required?: boolean;
}

async function installOneUnderLock(
  root: string,
  prefix: string,
  existingDeps: Record<string, string>,
  item: BuiltinInstallItem,
): Promise<void> {
  const { name, sourceDir } = item;
  const destDir = installedPackageDir(prefix, name);
  const existingSpec = existingDeps[name];
  const hasDir = existsSync(destDir);
  if (existingSpec !== undefined && !isBuiltinArchiveSpec(existingSpec)) {
    if (item.required) {
      throw new Error(
        `Required plugin '${name}' conflicts with an operator installation. Remove the installed package before upgrading.`,
      );
    }
    return;
  }

  // A dev build may overwrite the entry without replacing the package directory.
  const [manifest, folder] = await Promise.all([
    fs.stat(path.join(sourceDir, "package.json"), { bigint: true }),
    fs.stat(sourceDir, { bigint: true }),
  ]);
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
      await fs.cp(sourceDir, staged, { recursive: true, dereference: true });
    },
    spec,
    {
      beforeSwap: async (staged) => {
        const archivesDir = path.join(prefix, ARCHIVES_DIR);
        await fs.mkdir(archivesDir, { recursive: true });
        await tar.c(
          {
            gzip: { level: 1 },
            cwd: path.dirname(staged),
            file: path.join(archivesDir, archive),
            portable: true,
            mtime: PACK_MTIME,
          },
          [path.basename(staged)],
        );
      },
    },
  );
  existingDeps[name] = spec;

  if (prevStamp !== null) {
    const nextEntry = packageEntry(destDir);
    const nextStamp = nextEntry !== null ? entryStamp(nextEntry) : null;
    if (nextEntry !== null && nextStamp !== null && nextStamp <= prevStamp) {
      const bumped = (prevStamp + 10) / 1000;
      await fs.utimes(nextEntry, bumped, bumped).catch(() => {});
    }
  }
}

export async function installBuiltinPackage(
  root: string,
  name: string,
  sourceDir: string,
  options: { required?: boolean } = {},
): Promise<void> {
  const prefix = pluginsPrefix(root);
  return withPrefixLock(prefix, async () => {
    const existingDeps = await prefixDependencies(prefix);
    await installOneUnderLock(root, prefix, existingDeps, {
      name,
      sourceDir,
      ...(options.required ? { required: true } : {}),
    });
  });
}

/**
 * Installs a batch of builtin packages under ONE prefix lock acquisition instead of N serial
 * lock acquisitions and N repeated `package.json` reads.
 */
export async function installBuiltinPackages(
  root: string,
  items: readonly BuiltinInstallItem[],
): Promise<void> {
  if (items.length === 0) return;
  const prefix = pluginsPrefix(root);
  return withPrefixLock(prefix, async () => {
    const existingDeps = await prefixDependencies(prefix);
    for (const item of items) {
      await installOneUnderLock(root, prefix, existingDeps, item);
    }
  });
}

export async function installActiveBuiltins(
  root: string,
  specifiers: readonly string[],
  builtinBases: readonly PluginBase[],
): Promise<void> {
  const onlyBuiltins = builtinBases.filter((b) => b.builtin);
  if (onlyBuiltins.length === 0 || specifiers.length === 0) return;
  const items: BuiltinInstallItem[] = [];
  for (const name of specifiers) {
    const found = resolvePluginPackage(name, onlyBuiltins);
    if (found === null) continue;
    items.push({ name, sourceDir: found.dir });
  }
  await installBuiltinPackages(root, items);
}
