/**
 * The static-import boundaries between the Web App's libraries and its feature modules, as a
 * ratchet. The module tree checks the dependencies it can see (slots, `@Use`); a plain `import`
 * is invisible to it, so these rules are held here, over every file under `src/`:
 *
 * 1. A library — anything outside `features/` and `web-app/` (`lib/`, `api/`, `state/`, `rescue/`,
 *    `components/`, the root files) — imports nothing under `features/`. The exceptions are the
 *    composition root, `web-root.ts`, which imports each feature's `module.ts` to list it in the
 *    tree, and the internal hub, `internal.ts`, which re-exports the app's internals — the
 *    features that have not grown a package face yet included — for the web halves it compiles
 *    in from the domain libraries.
 * 2. A file of one module directory — `features/<a>/`, or `web-app/`, the frame's module — reaches
 *    another only through its `index.ts` (or `index.tsx`), never one of its inner files.
 * 3. No import cycle between module directories. An edge `features/a -> features/b` is reported
 *    when it lies on a cycle, i.e. both ends sit in the same strongly connected component.
 * 4. A `module.ts` or `<name>.module.ts` (a module class) is imported by the composition root
 *    and nothing else: a module reaches another through slots and interfaces, never through its
 *    class.
 *
 * The domain packages' web halves the app compiles in are part of the same graph: each half
 * the manifest of `web-modules.ts` registers is scanned as the module directory
 * `external/<name>/`, with the package faces resolved — a half's `@prismshadow/penguin-web/internal`
 * lands on the hub, an app file's `@prismshadow/penguin-library-<name>/web` on the half's entry —
 * so a cycle through the hub seam (dock ↔ terminal, say) is still an edge the scan sees.
 *
 * The code predates the rules, so what breaks them today is listed, one line per edge, in
 * `module-boundaries.baseline.txt`. A violation missing from the baseline fails; so does a
 * baseline line that no longer occurs. The list can only shrink: whoever removes a violation
 * deletes its line in the same change.
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { WEB_MODULES } from "./web-modules";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const BASELINE = fileURLToPath(new URL("./module-boundaries.baseline.txt", import.meta.url));

/** The domain packages' web halves, as virtual module directories: `external/<name>` → root. */
const EXTERNAL_ROOTS = new Map<string, string>([
  ...WEB_MODULES.filter((m) => m.externalRoot !== undefined).map((m): [string, string] => [
    `external/${m.name}`,
    join(REPO_ROOT, m.externalRoot!),
  ]),
  // Domain web halves without a standalone web-modules.ts test/strings entry still participate in
  // the boundary ratchet so code moved out of packages/web/src never loses boundary coverage.
  ...(["machine", "sandbox", "workspace"] as const).map((name): [string, string] => [
    `external/${name}`,
    join(REPO_ROOT, `library/${name}/src/web`),
  ]),
]);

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
 * The file a relative specifier lands on, as a key in the scan's space (src-relative, or
 * `external/<name>/…` for a domain package's web half), `null` for a bare package or anything
 * outside the scanned roots (the UI package, the server's types), and `undefined` when nothing
 * matches — which fails the test rather than silently narrowing it.
 */
function resolveImport(
  from: string,
  spec: string,
  isFile: (rel: string) => boolean,
): string | null | undefined {
  if (!spec.startsWith(".")) return null;
  const base = posix.normalize(posix.join(posix.dirname(from), spec));
  if (base.startsWith("../")) return null;
  // An asset (a stylesheet, the generated interface table) is not part of the graph.
  if (/\.(css|json|svg|png|wasm)$/.test(base)) return null;
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`];
  return candidates.find(isFile);
}

/**
 * The file a bare package specifier lands on when it names one of the graph's own surfaces:
 * the internal hub, or a domain package's `./web` face — its entry, or a `./web/*` subpath
 * (the package manifest's deep export). `null` for every other package.
 */
function resolvePackageImport(spec: string, isFile: (rel: string) => boolean): string | null {
  if (spec === "@prismshadow/penguin-web/internal") return INTERNAL_HUB;
  const face = /^@prismshadow\/penguin-library-([^/]+)\/web(?:\/(.+))?$/.exec(spec);
  if (face !== null && EXTERNAL_ROOTS.has(`external/${face[1]!}`)) {
    const prefix = `external/${face[1]!}`;
    if (face[2] === undefined) return `${prefix}/index.ts`;
    const base = `${prefix}/${face[2]!.replace(/\.js$/, "")}`;
    // An explicit `.ts` in the spec lands on the file itself first; the extensions and the
    // directory entry follow, as the relative resolver and `web-modules.test.ts` order them.
    const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`];
    // A deep export that resolves counts on its file; one that doesn't still names its
    // module's directory as a `.ts` file, so the face's rules read it rather than drop it.
    return candidates.find(isFile) ?? `${base}.ts`;
  }
  return null;
}

/** The composition root: the one file that lists module classes. */
const COMPOSITION_ROOT = "web-root.ts";

/** The internal hub: the one file that re-exports the app's internals to its web halves. */
const INTERNAL_HUB = "internal.ts";

/** Whether a file declares a module class. */
const isModuleFile = (file: string): boolean => /(^|\/|\.)module\.ts$/.test(file);

/**
 * The module directory a file belongs to: `features/<name>`, `web-app` for the frame, whose
 * modules (the web-app and its sidebar) reach features through their index files like any feature,
 * or `external/<name>` for a domain package's web half the app compiles in; null for a library.
 */
function moduleDirOf(file: string): string | null {
  if (file.startsWith("web-app/")) return "web-app";
  const external = /^external\/([^/]+)\//.exec(file);
  if (external !== null) return `external/${external[1]}`;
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

/** Applies the rules to a set of files; `read` and `isFile` take src-relative paths. */
function scan(
  files: readonly string[],
  read: (rel: string) => string,
  isFile: (rel: string) => boolean,
): Scan {
  const violations = new Set<string>();
  const unresolved: string[] = [];
  const featureEdges = new Map<string, Set<string>>();
  for (const file of files) {
    const own = moduleDirOf(file);
    for (const spec of specifiers(read(file))) {
      const found = resolveImport(file, spec, isFile);
      // `undefined` is a relative import that lands on no file — fail loudly; `null` is a
      // bare package or an asset, which the graph only knows when it names one of its own
      // surfaces.
      const target = found === null ? resolvePackageImport(spec, isFile) : found;
      if (target === undefined) unresolved.push(`${file}: ${spec}`);
      if (target == null || !/\.tsx?$/.test(target)) continue;
      // The hub is a graph node of its own: an edge a module half draws to it, or one its
      // re-exports draw from it to a module, closes cycles like any feature-to-feature edge.
      if (target === INTERNAL_HUB) {
        if (own !== null) {
          const set = featureEdges.get(own) ?? new Set<string>();
          set.add(INTERNAL_HUB);
          featureEdges.set(own, set);
        }
        continue;
      }
      const other = moduleDirOf(target);
      // A module class is the composition root's to import — except a module directory's own
      // entry, which carries its module class out (an external half's face re-exports it).
      if (
        isModuleFile(target) &&
        file !== COMPOSITION_ROOT &&
        !(other === own && /(^|\/)index\.tsx?$/.test(file))
      ) {
        violations.add(`${file} -> ${target}`);
        continue;
      }
      if (other === null || other === own) continue;
      if (file === COMPOSITION_ROOT && isModuleFile(target)) continue;
      if (own === null) {
        // A library may use WebApp's public surface (the router's types) and the internal hub may
        // re-export a feature whose package face has not landed yet; the composition root imports
        // each compiled-in half through its entry, as it does its own features' module classes.
        // Never anything else.
        if (
          other !== "web-app" &&
          file !== INTERNAL_HUB &&
          !(file === COMPOSITION_ROOT && /\/index\.tsx?$/.test(target))
        )
          violations.add(`${file} -> ${target}`);
        else if (file === INTERNAL_HUB && other !== null) {
          // The hub's re-export of a module's surface is an edge of the cycle graph too.
          const set = featureEdges.get(INTERNAL_HUB) ?? new Set<string>();
          set.add(other);
          featureEdges.set(INTERNAL_HUB, set);
        }
        continue;
      }
      if (!/^(features\/[^/]+|web-app|external\/[^/]+)\/index\.tsx?$/.test(target)) {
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
  // One graph over the app's own sources and the domain packages' web halves it compiles in.
  const roots = [
    { prefix: "", root: SRC },
    ...[...EXTERNAL_ROOTS].map(([prefix, root]) => ({ prefix: `${prefix}/`, root })),
  ];
  const files = roots.flatMap(({ prefix, root }) =>
    sourceFiles(root).map((rel) => `${prefix}${rel}`),
  );
  const byKey = new Map(
    roots.flatMap(({ prefix, root }) =>
      sourceFiles(root).map((rel) => [`${prefix}${rel}`, join(root, rel)] as const),
    ),
  );
  const isFile = (rel: string): boolean => byKey.has(rel);
  const read = (rel: string): string => readFileSync(byKey.get(rel)!, "utf8");
  return scan(files, read, isFile);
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

  it("resolves a deep-path face import that names its file, extensionless or with .ts", () => {
    expect(
      resolvePackageImport(
        "@prismshadow/penguin-library-terminal/web/module.ts",
        (rel) => rel === "external/terminal/module.ts",
      ),
    ).toBe("external/terminal/module.ts");
    expect(
      resolvePackageImport(
        "@prismshadow/penguin-library-terminal/web/terminal-keys",
        (rel) => rel === "external/terminal/terminal-keys.ts",
      ),
    ).toBe("external/terminal/terminal-keys.ts");
    expect(
      resolvePackageImport("@prismshadow/penguin-library-terminal/web", (rel) =>
        rel.startsWith("external/terminal/"),
      ),
    ).toBe("external/terminal/index.ts");
  });

  it("reads a deep-path face import of a module class through the half's rules", () => {
    const tree: Record<string, string> = {
      "web-app/index.ts": "",
      "web-app/router.tsx":
        'import { TerminalModule } from "@prismshadow/penguin-library-terminal/web/module.ts";',
      "external/terminal/index.ts": "",
      "external/terminal/module.ts": "",
    };
    const result = scan(
      Object.keys(tree),
      (rel) => tree[rel]!,
      (rel) => rel in tree,
    );
    expect(result.violations).toEqual(["web-app/router.tsx -> external/terminal/module.ts"]);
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

describe("module boundaries in packages/web/src", () => {
  const actual = scanSrc();
  const recorded = baseline();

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
