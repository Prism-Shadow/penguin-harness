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

/** WebUI delivery plugins (`plugins/webui/<name>/src/web/`) compiled into the Web App. */
const WEBUI_ROOTS: Readonly<Record<string, string>> = (() => {
  const webui = join(REPO_ROOT, "plugins", "webui");
  if (!existsSync(webui)) return {};
  const roots: Record<string, string> = {};
  for (const entry of readdirSync(webui, { withFileTypes: true })) {
    const web = join(webui, entry.name, "src", "web");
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

/** Applies the module rules to an external web half; its findings carry `prefix`. */
function scanExternalWeb(root: string, prefix: string): Scan {
  const isFile = (rel: string): boolean => {
    try {
      return statSync(join(root, rel)).isFile();
    } catch {
      return false;
    }
  };
  const result = scan(
    // The half's own test directory is a consumer, not production surface: its tests reach the
    // host through the app's test aliases, so the module rules that keep the half's faces apart
    // don't read it (the terminal half's test/ predated this explicit skip).
    sourceFiles(root).filter((rel) => !rel.startsWith("test/")),
    (rel) => readFileSync(join(root, rel), "utf8"),
    isFile,
    libraryRules(root),
  );
  return {
    violations: result.violations.map((line) => prefix + line),
    unresolved: result.unresolved.map((line) => prefix + line),
  };
}

/** Applies the module rules to a library web half; its findings carry the {@link libraryPrefix}. */
function scanLibrary(domain: string): Scan {
  return scanExternalWeb(LIBRARY_ROOTS[domain]!, libraryPrefix(domain));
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

describe("module boundaries in packages/web/src and the library web halves", () => {
  const actual = (() => {
    const src = scanSrc();
    const libraries = Object.keys(LIBRARY_ROOTS).map(scanLibrary);
    const webui = Object.entries(WEBUI_ROOTS).map(([name, root]) =>
      scanExternalWeb(root, `plugins/webui/${name}/src/web/`),
    );
    const all = [...libraries, ...webui];
    return {
      violations: [...src.violations, ...all.flatMap((s) => s.violations)].sort(),
      unresolved: [...src.unresolved, ...all.flatMap((s) => s.unresolved)].sort(),
    };
  })();
  const recorded = baseline();

  it("scans the library web halves the app compiles in", () => {
    expect(Object.keys(LIBRARY_ROOTS).sort()).toEqual([
      "agent",
      "auth",
      "machine",
      "messaging",
      "model",
      "observability",
      "organization",
      "project",
      "sandbox",
      "session",
      "setting",
      "terminal",
      "trace",
      "workbench",
      "workspace",
    ]);
    expect(Object.keys(WEBUI_ROOTS).sort()).toEqual(["plugin"]);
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
