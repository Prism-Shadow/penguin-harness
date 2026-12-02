/**
 * The static-import boundaries between the Web App's libraries and its feature modules, as a
 * ratchet. The module tree checks the dependencies it can see (slots, `@Use`); a plain `import`
 * is invisible to it, so these rules are held here, over every file under `src/`:
 *
 * 1. A library — anything outside `features/` and `web-app/` (`lib/`, `api/`, `state/`, `rescue/`,
 *    `components/`, the root files) — imports nothing under `features/`. The one exception is the
 *    composition root, `web-root.ts`, which imports each feature's `module.ts` to list it in the
 *    tree.
 * 2. A file of one module directory — `features/<a>/`, or `web-app/`, the frame's module — reaches
 *    another only through its `index.ts` (or `index.tsx`), never one of its inner files.
 * 3. No import cycle between module directories. An edge `features/a -> features/b` is reported
 *    when it lies on a cycle, i.e. both ends sit in the same strongly connected component.
 * 4. A `module.ts` or `<name>.module.ts` (a module class) is imported by the composition root
 *    and nothing else: a module reaches another through slots and interfaces, never through its
 *    class.
 *
 * The code predates the rules, so what breaks them today is listed, one line per edge, in
 * `module-boundaries.baseline.txt`. A violation missing from the baseline fails; so does a
 * baseline line that no longer occurs. The list can only shrink: whoever removes a violation
 * deletes its line in the same change.
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { libraryWebAliases } from "../vite.config";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const BASELINE = fileURLToPath(new URL("./module-boundaries.baseline.txt", import.meta.url));
/** The repo root: the base of the domains' library packages the app compiles in. */
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * The library domains' web halves (`library/<domain>/src/web/`), keyed by domain: the app
 * compiles that TypeScript source in (vite.config.ts's alias table), so the same rules hold
 * there — one wave of moves must not take a guard's subject out of its scan.
 */
const LIBRARY_ROOTS: Readonly<Record<string, string>> = (() => {
  const libraries = join(REPO_ROOT, "library");
  if (!existsSync(libraries)) return {};
  const roots: Record<string, string> = {};
  for (const entry of readdirSync(libraries, { withFileTypes: true })) {
    const web = join(libraries, entry.name, "src", "web");
    if (entry.isDirectory() && existsSync(web) && statSync(web).isDirectory()) {
      roots[entry.name] = web;
    }
  }
  return roots;
})();

/** Every `.ts`/`.tsx` under `dir`, as POSIX paths relative to it. */
function sourceFiles(dir: string, rel = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const next = rel === "" ? entry.name : `${rel}/${entry.name}`;
    if (entry.isDirectory()) out.push(...sourceFiles(dir, next));
    else if (/\.tsx?$/.test(entry.name)) out.push(next);
  }
  return out;
}

/** Every module specifier a file names: static, type-only, re-exports and dynamic `import()`. */
function specifiers(text: string): string[] {
  return ts.preProcessFile(text, true, true).importedFiles.map((ref) => ref.fileName);
}

/**
 * The src-relative file a relative specifier lands on, `null` for a bare package or anything
 * outside src (the UI package, the server's types), and `undefined` when nothing matches — which
 * fails the test rather than silently narrowing it.
 */
function resolveImport(
  from: string,
  spec: string,
  isFile: (rel: string) => boolean,
): string | null | undefined {
  if (!spec.startsWith(".")) return null;
  const base = posix.normalize(posix.join(posix.dirname(from), spec));
  if (base.startsWith("../")) return null;
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`];
  return candidates.find(isFile);
}

/** The composition root: the one file that lists module classes. */
const COMPOSITION_ROOT = "web-root.ts";

/** Whether a file declares a module class. */
const isModuleFile = (file: string): boolean => /(^|\/|\.)module\.ts$/.test(file);

/**
 * The module directory a file belongs to: `features/<name>`, or `web-app` for the frame, whose
 * modules (the web-app and its sidebar) reach features through their index files like any feature;
 * null for a library.
 */
function moduleDirOf(file: string): string | null {
  if (file.startsWith("web-app/")) return "web-app";
  const match = /^features\/([^/]+)\//.exec(file);
  return match === null ? null : `features/${match[1]}`;
}

/** Inter-feature edges that lie on a cycle: both ends in one strongly connected component. */
function cycleEdges(edges: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  // Tarjan's algorithm; the graph is a few dozen feature directories.
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const component = new Map<string, number>();
  const stack: string[] = [];
  let counter = 0;
  let components = 0;
  const visit = (node: string): void => {
    index.set(node, counter);
    low.set(node, counter);
    counter++;
    stack.push(node);
    for (const next of edges.get(node) ?? []) {
      if (!index.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node)!, low.get(next)!));
      } else if (!component.has(next)) {
        low.set(node, Math.min(low.get(node)!, index.get(next)!));
      }
    }
    if (low.get(node) === index.get(node)) {
      let member: string;
      do {
        member = stack.pop()!;
        component.set(member, components);
      } while (member !== node);
      components++;
    }
  };
  for (const node of edges.keys()) if (!index.has(node)) visit(node);
  const out: string[] = [];
  for (const [from, targets] of edges) {
    for (const to of targets) {
      if (component.get(from) === component.get(to)) out.push(`cycle: ${from} -> ${to}`);
    }
  }
  return out;
}

interface Scan {
  violations: string[];
  unresolved: string[];
}

/**
 * The rules a scanned root is held to, spelled for that root's layout: the app's `src/` and
 * each library web half share the shape (module directories with an `index.ts`, one composition
 * root), but their names differ.
 */
interface ScanRules {
  /** The one file that may import module classes. */
  compositionRoot: string;
  /** The module directory a file belongs to, `null` for a library file of the root. */
  moduleDirOf(file: string): string | null;
  /** Whether a library file of the root may import into the module directory at all. */
  libraryMayImport(other: string): boolean;
  /** Whether a module directory's public surface (its `index.ts`) may reach another module directory at all. */
  isIndexFile(target: string): boolean;
  /** Whether the composition root may import a module directory's `index.ts` (the library entries list their modules). */
  compositionRootMayImportIndex: boolean;
}

/** The app's `src/` spelling of the rules. */
const SRC_RULES: ScanRules = {
  compositionRoot: COMPOSITION_ROOT,
  moduleDirOf,
  libraryMayImport: (other) => other === "web-app",
  isIndexFile: (target) => /^(features\/[^/]+|web-app)\/index\.tsx?$/.test(target),
  compositionRootMayImportIndex: false,
};

/** A library web half's spelling: its modules sit one level down, the entry `index.ts` is the composition root. */
const libraryRules = (root: string): ScanRules => {
  const isModuleSubdir = (name: string) =>
    existsSync(join(root, name, "index.ts")) || existsSync(join(root, name, "index.tsx"));
  return {
    compositionRoot: "index.ts",
    moduleDirOf: (file) => {
      const match = /^([^/]+)\//.exec(file);
      return match !== null && isModuleSubdir(match[1]!) ? match[1]! : null;
    },
    libraryMayImport: () => false,
    isIndexFile: (target) => /^([^/]+)\/index\.tsx?$/.test(target),
    compositionRootMayImportIndex: true,
  };
};

/** Applies the rules to a set of files; `read` and `isFile` take root-relative paths. */
function scan(
  files: readonly string[],
  read: (rel: string) => string,
  isFile: (rel: string) => boolean,
  rules: ScanRules = SRC_RULES,
): Scan {
  const violations = new Set<string>();
  const unresolved: string[] = [];
  const featureEdges = new Map<string, Set<string>>();
  for (const file of files) {
    const own = rules.moduleDirOf(file);
    for (const spec of specifiers(read(file))) {
      const target = resolveImport(file, spec, isFile);
      if (target === undefined) unresolved.push(`${file}: ${spec}`);
      if (target == null || !/\.tsx?$/.test(target)) continue;
      if (isModuleFile(target) && file !== rules.compositionRoot) {
        violations.add(`${file} -> ${target}`);
        continue;
      }
      const other = rules.moduleDirOf(target);
      if (other === null || other === own) continue;
      if (file === rules.compositionRoot && isModuleFile(target)) continue;
      if (
        file === rules.compositionRoot &&
        rules.compositionRootMayImportIndex &&
        rules.isIndexFile(target)
      ) {
        continue;
      }
      if (own === null) {
        // A library may use WebApp's public surface (the router's types); never a feature.
        if (!rules.libraryMayImport(other)) violations.add(`${file} -> ${target}`);
        continue;
      }
      if (!rules.isIndexFile(target)) {
        violations.add(`${file} -> ${target}`);
      }
      const set = featureEdges.get(own) ?? new Set<string>();
      set.add(other);
      featureEdges.set(own, set);
    }
  }
  for (const line of cycleEdges(featureEdges)) violations.add(line);
  return { violations: [...violations].sort(), unresolved };
}

function scanSrc(): Scan {
  const isFile = (rel: string): boolean => {
    try {
      return statSync(join(SRC, rel)).isFile();
    } catch {
      return false;
    }
  };
  return scan(sourceFiles(SRC), (rel) => readFileSync(join(SRC, rel), "utf8"), isFile);
}

/** The prefix that names a library web half's file in the findings, unambiguous against `src/`'s. */
const libraryPrefix = (domain: string) => `library/${domain}/src/web/`;

/** The plugin face's sources: `@prismshadow/penguin-web-plugin`, the one package a plugin's web half may use. */
const WEB_PLUGIN_SRC = fileURLToPath(new URL("../../web-plugin/src", import.meta.url));

/** One scanned root: a directory of `.ts`/`.tsx` sources held to one set of module rules. */
interface Root {
  /** The prefix that names this root's files in the findings (`""` for the app's `src/`). */
  prefix: string;
  dir: string;
  rules: ScanRules;
}

/** The library web half a domain compiles in, as one root. */
const libraryRoot = (domain: string): Root => ({
  prefix: libraryPrefix(domain),
  dir: LIBRARY_ROOTS[domain]!,
  rules: libraryRules(LIBRARY_ROOTS[domain]!),
});

/** The roots the app compiles in: its own `src/`, every library web half, the plugin face. */
const ROOTS: readonly Root[] = [
  { prefix: "", dir: SRC, rules: SRC_RULES },
  ...Object.keys(LIBRARY_ROOTS).map(libraryRoot),
  { prefix: "packages/web-plugin/src/", dir: WEB_PLUGIN_SRC, rules: libraryRules(WEB_PLUGIN_SRC) },
];

/**
 * Whether `candidate` (a native path) lies within the scanned root `dir`: containment goes by
 * path segments, not by a string prefix — a prefix without a trailing separator would let a
 * sibling directory (`web`, `web-plugin`) match. Both separators are accepted: the roots come
 * from `fileURLToPath`, whose shape is the running platform's, and the alias tests feed
 * Windows-style paths in on any platform.
 */
function withinRoot(dir: string, candidate: string): boolean {
  const root = normalizePath(dir);
  const inner = normalizePath(candidate);
  const prefix = root.endsWith("/") ? root : `${root}/`;
  return inner !== root && inner.startsWith(prefix);
}

/** The root-relative path as the findings and the baseline name it: always `/`-separated. */
function reportedRel(dir: string, candidate: string): string {
  const root = normalizePath(dir);
  const prefix = root.endsWith("/") ? root : `${root}/`;
  const inner = normalizePath(candidate);
  return inner.startsWith(prefix) ? inner.slice(prefix.length) : inner;
}

/** Folds both path separators onto `/`; nothing else about the path is touched. */
function normalizePath(p: string): string {
  return p.split(/[/\\]/).join("/");
}

/** Answers whether `dir`/`rel` names a file (native paths; `rel` is `/`-separated). */
function statFile(dir: string, rel: string): boolean {
  try {
    return statSync(join(dir, rel)).isFile();
  } catch {
    return false;
  }
}

/**
 * The root-relative file an alias specifier (`@prismshadow/penguin-web/internal`, a library
 * domain's `web` entry, a feature alias) lands on, through the alias table the app compiles with
 * (vite.config.ts's `libraryWebAliases`): the scanned root it sits in and the path under it.
 * The table's replacements and the roots are native paths, separators included — so the
 * containment and the reported path handle Windows' `\` as they handle POSIX' `/`. `null` when
 * nothing in a scanned root matches (the UI package, the server's types — outside the scan);
 * `undefined` when the alias matches but names no file, which fails the test rather than
 * silently narrowing it.
 */
function resolveAlias(
  spec: string,
  aliases: readonly { find: string | RegExp; replacement: string }[] = libraryWebAliases,
  roots: readonly Root[] = ROOTS,
  isFile: (dir: string, rel: string) => boolean = statFile,
): { root: Root; rel: string } | null | undefined {
  for (const { find, replacement } of aliases) {
    const match = typeof find === "string" ? (spec === find ? [spec] : null) : find.exec(spec);
    if (match === null) continue;
    const base = match.length > 1 ? replacement.replace("$1", match[1]!) : replacement;
    const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`];
    for (const candidate of candidates) {
      const root = roots.find((r) => withinRoot(r.dir, candidate));
      if (root === undefined) return null; // the alias names a file outside the scanned roots
      const rel = reportedRel(root.dir, candidate);
      try {
        if (isFile(root.dir, rel)) return { root, rel };
      } catch {
        /* not a file: try the next candidate shape */
      }
    }
    return undefined;
  }
  return null;
}

/** Wraps a resolved root-relative path with the root it resolved in. */
const withRoot = (root: Root) => (rel: string | null | undefined) =>
  rel === undefined || rel === null ? rel : { root, rel };

/** The module-directory key a file belongs to, prefixed by its root so roots cannot collide. */
const moduleKeyOf = (root: Root, file: string): string | null => {
  const dir = root.rules.moduleDirOf(file);
  return dir === null ? null : `${root.prefix}${dir}`;
};

/**
 * The rules applied across all the roots at once: one edge table, one cycle check — the app's
 * sources, the library web halves and the plugin face are one compiled program, and a boundary
 * the compilation crosses is a boundary the scan must see.
 */
function scanAll(): Scan {
  const violations = new Set<string>();
  const unresolved: string[] = [];
  const featureEdges = new Map<string, Set<string>>();
  const isFile = (root: Root, rel: string): boolean => {
    try {
      return statSync(join(root.dir, rel)).isFile();
    } catch {
      return false;
    }
  };
  const files = ROOTS.flatMap((root) => sourceFiles(root.dir).map((rel) => ({ root, rel })));
  for (const { root, rel } of files) {
    const own = moduleKeyOf(root, rel);
    const from = `${root.prefix}${rel}`;
    for (const spec of specifiers(readFileSync(join(root.dir, rel), "utf8"))) {
      const target = spec.startsWith(".")
        ? withRoot(root)(resolveImport(rel, spec, (candidate) => isFile(root, candidate)))
        : resolveAlias(spec);
      if (target === undefined) unresolved.push(`${from}: ${spec}`);
      if (target == null || !/\.tsx?$/.test(target.rel)) continue;
      const to = `${target.root.prefix}${target.rel}`;
      const targetRules = target.root.rules;
      // A module class is imported by its own root's composition root — or by the app's
      // composition root, which lists every module the app compiles in, whatever root it sits in.
      if (isModuleFile(target.rel)) {
        if (!(
          (root === target.root && rel === targetRules.compositionRoot) ||
          rel === COMPOSITION_ROOT
        )) {
          violations.add(`${from} -> ${to}`);
        }
        continue;
      }
      const other = moduleKeyOf(target.root, target.rel);
      if (other === null || other === own) continue;
      if (
        root === target.root &&
        targetRules.compositionRootMayImportIndex &&
        targetRules.isIndexFile(target.rel) &&
        rel === targetRules.compositionRoot
      ) {
        continue;
      }
      if (own === null) {
        // A library may use the frame's public surface (the router's types); never a feature.
        if (!targetRules.libraryMayImport(other)) violations.add(`${from} -> ${to}`);
        continue;
      }
      if (!targetRules.isIndexFile(target.rel)) violations.add(`${from} -> ${to}`);
      const set = featureEdges.get(own) ?? new Set<string>();
      set.add(other);
      featureEdges.set(own, set);
    }
  }
  for (const line of cycleEdges(featureEdges)) violations.add(line);
  return { violations: [...violations].sort(), unresolved };
}

function baseline(): string[] {
  return readFileSync(BASELINE, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

describe("the import scan", () => {
  const files: Record<string, string> = {
    "app.tsx": [
      "import {",
      "  a,",
      "  b,",
      '} from "./features/chat/chat-page";',
      'import type { T } from "./lib/x";',
    ].join("\n"),
    "lib/x.ts": 'export type { M } from "../features/models/model";',
    "features/chat/chat-page.tsx": [
      'const lazy = () => import("../models");',
      'import { inner } from "../models/model";',
    ].join("\n"),
    "features/models/index.ts": 'export * from "./model";',
    "features/models/model.ts": 'import type { C } from "../chat/chat-page";',
  };
  const result = scan(
    Object.keys(files),
    (rel) => files[rel]!,
    (rel) => rel in files,
  );

  it("sees multi-line, type-only, re-exported and dynamic imports", () => {
    expect(result.violations).toEqual([
      "app.tsx -> features/chat/chat-page.tsx",
      "cycle: features/chat -> features/models",
      "cycle: features/models -> features/chat",
      "features/chat/chat-page.tsx -> features/models/model.ts",
      "features/models/model.ts -> features/chat/chat-page.tsx",
      "lib/x.ts -> features/models/model.ts",
    ]);
  });

  it("lets the composition root import module classes, and nothing else import them", () => {
    const tree: Record<string, string> = {
      "web-root.ts": [
        'import { WebAppModule } from "./web-app/module";',
        'import { SessionsModule } from "./state/sessions.module";',
        'import { ChatModule } from "./features/chat/module";',
        'import { ChatPage } from "./features/chat/chat-page";',
      ].join("\n"),
      "web-app/module.ts": 'import type { UserEventHandlers } from "../state/user-events";',
      "web-app/router.tsx": 'import type { WebApp } from "./module";',
      "state/sessions.module.ts": "",
      "state/user-events.ts": "",
      "state/sessions.tsx": 'import { SessionsModule } from "./sessions.module";',
      "features/chat/module.ts": 'import { ChatPage } from "./chat-page";',
      "features/chat/chat-page.tsx": 'import { ChatModule } from "./module";',
    };
    const result = scan(
      Object.keys(tree),
      (rel) => tree[rel]!,
      (rel) => rel in tree,
    );
    expect(result.violations).toEqual([
      "features/chat/chat-page.tsx -> features/chat/module.ts",
      "state/sessions.tsx -> state/sessions.module.ts",
      "web-app/router.tsx -> web-app/module.ts",
      "web-root.ts -> features/chat/chat-page.tsx",
    ]);
  });

  it("holds the web-app to a module's rules: other modules only through their index files", () => {
    const tree: Record<string, string> = {
      "web-app/sidebar/rail.tsx": [
        'import { ChatDrafts } from "../../features/chat";',
        'import { DRAFT } from "../../features/chat/chat-page";',
      ].join("\n"),
      "web-app/index.ts": "",
      "web-app/router.tsx": "",
      "features/chat/index.ts": "",
      "features/chat/chat-page.tsx": "",
      "features/list/list.tsx": [
        'import { useWebAppPages } from "../../web-app";',
        'import { AppRouter } from "../../web-app/router";',
      ].join("\n"),
      "main.tsx": 'import type { AppRouterProps } from "./web-app/router";',
    };
    const result = scan(
      Object.keys(tree),
      (rel) => tree[rel]!,
      (rel) => rel in tree,
    );
    expect(result.violations).toEqual([
      "features/list/list.tsx -> web-app/router.tsx",
      "web-app/sidebar/rail.tsx -> features/chat/chat-page.tsx",
    ]);
  });

  it("reports a relative import that lands on no file", () => {
    const broken = scan(
      ["lib/a.ts"],
      () => 'import "./missing";',
      () => false,
    );
    expect(broken.unresolved).toEqual(["lib/a.ts: ./missing"]);
  });
});

describe("alias resolution over native paths", () => {
  /**
   * Windows-style roots: the app's `src/` and a library web half, backslash separators and a
   * drive letter — the shape `fileURLToPath` produces on Windows, which the real alias table's
   * replacements then carry into `resolveAlias`.
   */
  const windowsRoots: readonly Root[] = [
    { prefix: "", dir: "C:\\repo\\packages\\web\\src", rules: SRC_RULES },
    {
      prefix: "library/machine/src/web/",
      dir: "C:\\repo\\library\\machine\\src\\web",
      rules: libraryRules("C:\\repo\\library\\machine\\src\\web"),
    },
  ];
  const machineAliases = [
    {
      find: /^@prismshadow\/penguin-library-machine\/web\/(.*)$/,
      replacement: "C:\\repo\\library\\machine\\src\\web\\$1",
    },
  ];
  const machineFile = (dir: string, rel: string) =>
    dir === windowsRoots[1]!.dir && rel === "machines-account.tsx";

  it("resolves a deep alias onto a Windows-style root, reported `/`-separated", () => {
    const resolved = resolveAlias(
      "@prismshadow/penguin-library-machine/web/machines-account",
      machineAliases,
      windowsRoots,
      machineFile,
    );
    expect(resolved).toEqual({ root: windowsRoots[1], rel: "machines-account.tsx" });
  });

  it("resolves a whole-entry alias (no capture) onto a Windows-style root", () => {
    const resolved = resolveAlias(
      "@prismshadow/penguin-web/internal",
      [
        {
          find: "@prismshadow/penguin-web/internal",
          replacement: "C:\\repo\\packages\\web\\src\\internal.ts",
        },
      ],
      windowsRoots,
      (dir, rel) => dir === windowsRoots[0]!.dir && rel === "internal.ts",
    );
    expect(resolved).toEqual({ root: windowsRoots[0], rel: "internal.ts" });
  });

  it("does not take a sibling directory sharing a string prefix for the root", () => {
    // `web` is a string prefix of `web-plugin`'s path; the native relative path refuses it.
    const pluginRoot: Root = {
      prefix: "packages/web-plugin/src/",
      dir: "C:\\repo\\packages\\web-plugin\\src",
      rules: libraryRules("C:\\repo\\packages\\web-plugin\\src"),
    };
    const appRoot: Root = { prefix: "", dir: "C:\\repo\\packages\\web", rules: SRC_RULES };
    const resolved = resolveAlias(
      "@prismshadow/penguin-library-machine/web/x",
      [
        {
          find: /^@prismshadow\/penguin-library-machine\/web\/(.*)$/,
          replacement: "C:\\repo\\packages\\web-plugin\\src\\$1",
        },
      ],
      [appRoot, pluginRoot],
      (dir, rel) => dir === pluginRoot.dir && rel === "x.ts",
    );
    expect(resolved).toEqual({ root: pluginRoot, rel: "x.ts" });
  });

  it("answers null for an alias naming a file outside every root", () => {
    const resolved = resolveAlias(
      "@prismshadow/penguin-server/model-catalog",
      [
        {
          find: /^@prismshadow\/penguin-server\/model-catalog$/,
          replacement: "C:\\elsewhere\\catalog.ts",
        },
      ],
      windowsRoots,
      () => true,
    );
    expect(resolved).toBeNull();
  });
});

describe("module boundaries in packages/web/src and the library web halves", () => {
  const actual = scanAll();
  const recorded = baseline();

  it("scans the library web halves the app compiles in, and the plugin face", () => {
    expect(ROOTS.map((root) => root.prefix).sort()).toEqual([
      "",
      "library/agent/src/web/",
      "library/machine/src/web/",
      "library/messaging/src/web/",
      "library/model/src/web/",
      "library/observability/src/web/",
      "library/organization/src/web/",
      "library/plugin/src/web/",
      "library/project/src/web/",
      "library/sandbox/src/web/",
      "library/session/src/web/",
      "library/setting/src/web/",
      "library/terminal/src/web/",
      "library/trace/src/web/",
      "library/workbench/src/web/",
      "library/workspace/src/web/",
      "packages/web-plugin/src/",
    ]);
  });

  it("resolves every relative import", () => {
    expect(actual.unresolved).toEqual([]);
  });

  it("keeps the baseline sorted and free of duplicates", () => {
    expect(recorded).toEqual([...new Set(recorded)].sort());
  });

  it("breaks no boundary the baseline does not already list", () => {
    const fresh = actual.violations.filter((line) => !recorded.includes(line));
    expect(
      fresh,
      "New boundary violations. Import the other feature through its index.ts, or move the " +
        "shared code into lib/; do not add lines to the baseline.",
    ).toEqual([]);
  });

  it("lists no violation that is gone (delete the line)", () => {
    const gone = recorded.filter((line) => !actual.violations.includes(line));
    expect(
      gone,
      `These lines no longer occur; delete them from ${relative(dirname(SRC), BASELINE)}.`,
    ).toEqual([]);
  });
});
