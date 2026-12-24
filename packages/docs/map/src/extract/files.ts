/**
 * The data folder as the code lays it out. `packages/core/src/state/paths.ts` defines most of it as
 * functions, so those are called; a folder directly under the root is also found where a source
 * joins a name to the root; anything deeper is written in the content and proved by its `code`.
 */
import fs from "node:fs";
import path from "node:path";
import * as paths from "../../../../core/src/state/paths";
import type { CodePlace } from "../types";

const PATHS_FILE = "packages/core/src/state/paths.ts";

/** What a path function's argument stands for. */
const ARGUMENTS: Record<string, string> = {
  root: "",
  projectId: "<project>",
  agentId: "<agent>",
  sessionId: "<session>",
  workbenchId: "<app>",
  scopeKey: "<scope>",
};

/** Where something used to be: only what cleans up after an older version reads it. */
const FORMER = new Set(["legacyProjectDir", "initial-admin-password"]);

/** A `path.join(root, …)` whose `root` is some other folder than the data root. */
const OTHER_ROOTS = [
  "packages/core/src/environment/tools/command/ripgrep.ts",
  "packages/core/src/plugin/library-host.ts",
  "plugins/agent-state-gix/src/binary.ts",
  "plugins/browser-automation/src/server/import/",
  "plugins/penguin-testing-electron/",
  "plugins/sandbox-wsl/",
];

/** A path of the data folder -> what makes it. */
export type DataPaths = Map<string, CodePlace[]>;

/** Every path a function of `paths.ts` gives, by calling it with names in place of ids. */
function pathsFromFunctions(): [string, string][] {
  // Folders under `run/` are named by a hash of the id.
  const hashed = new Map(
    Object.values(ARGUMENTS).map((name) => [paths.runSegment(name), name] as const),
  );
  return Object.entries(paths).flatMap(([symbol, value]): [string, string][] => {
    if (typeof value !== "function" || !/(?:Dir|Path)$/.test(symbol) || FORMER.has(symbol))
      return [];
    const names = /\(([^)]*)\)/
      .exec(String(value))?.[1]!
      .split(",")
      .map((name) => name.trim());
    if (names?.[0] !== "root" || !names.every((name) => name in ARGUMENTS)) return [];
    const made = (value as (...args: string[]) => string)(...names.map((n) => ARGUMENTS[n]!));
    const segments = made.split(path.sep).map((segment) => hashed.get(segment) ?? segment);
    return [[segments.join("/"), symbol]];
  });
}

const JOIN = /path\.join\(\s*([\w.#()]+),\s*(?:"([^"]+)"|([A-Z][A-Z_]+))/g;
const ROOT = /(?:^|\.)(?:root|dataRoot)(?:\(\))?$/;

/** The names that sources join to the data root, with the file and line that do. */
function namesAtRoot(repo: string): [string, CodePlace][] {
  const files = fs
    .globSync("{library,packages,plugins}/*/src/**/*.ts", {
      cwd: repo,
      exclude: (name) => ["node_modules", "dist", "web"].includes(path.basename(name)),
    })
    .map((file) => file.split(path.sep).join("/"))
    .filter((file) => !OTHER_ROOTS.some((other) => file.startsWith(other)))
    .sort();
  const texts = files.map(
    (file) => [file, fs.readFileSync(path.join(repo, file), "utf8")] as const,
  );
  const constants = new Map(
    texts.flatMap(([, text]) =>
      [...text.matchAll(/^(?:export )?const ([A-Z][A-Z_]+) = "([^"]+)"/gm)].map(
        (match) => [match[1]!, match[2]!] as const,
      ),
    ),
  );
  return texts.flatMap(([file, text]) =>
    [...text.matchAll(JOIN)].flatMap(
      ([, root, literal, constant], index): [string, CodePlace][] => {
        const name = literal ?? constants.get(constant!);
        if (!ROOT.test(root!) || name === undefined || FORMER.has(name)) return [];
        const at = [...text.matchAll(JOIN)][index]!.index;
        const line = text.slice(0, at).split("\n").length;
        const role = { zh: "代码里的位置", en: "Where the code names it" };
        return [[name.split("/")[0]!, { path: file, line, role }]];
      },
    ),
  );
}

export function readDataPaths(repo: string): DataPaths {
  const found: DataPaths = new Map();
  for (const [file, symbol] of pathsFromFunctions())
    found.set(file, [
      ...(found.get(file) ?? []),
      { path: PATHS_FILE, symbol, role: { zh: "决定它的位置", en: "Decides where it is" } },
    ]);
  // A folder that holds one folder per id and nothing else is one line: `projects/<project>`.
  for (const folder of [...found.keys()].sort((a, b) => b.length - a.length)) {
    const below = [...found.keys()].filter((file) => file.startsWith(`${folder}/`));
    const [only] = below.filter((file) => /^<[^/]+>$/.test(file.slice(folder.length + 1)));
    if (only === undefined || !below.every((file) => `${file}/`.startsWith(`${only}/`))) continue;
    found.set(only, [...found.get(folder)!, ...found.get(only)!]);
    found.delete(folder);
  }
  for (const [name, code] of namesAtRoot(repo))
    if (![...found.keys()].some((file) => `${file}/`.startsWith(`${name}/`)))
      found.set(name, [code]);
  return found;
}

/** Whether a file's text names the last part of a data path: what proves a written one. */
export function namesPath(repo: string, file: string, dataPath: string): boolean {
  const full = path.join(repo, file);
  const last = dataPath.split("/").findLast((segment) => !segment.startsWith("<")) ?? dataPath;
  const fixed = last
    .split("<")
    .sort((a, b) => b.length - a.length)[0]!
    .replace(/^>/, "");
  return fs.statSync(full, { throwIfNoEntry: false })?.isFile() === true
    ? fs.readFileSync(full, "utf8").includes(fixed)
    : false;
}
