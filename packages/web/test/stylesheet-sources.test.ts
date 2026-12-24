/**
 * The Web App's stylesheet (src/styles.css) reaches every source it compiles in.
 *
 * Tailwind writes a utility into the sheet only when it finds the class string in a file it
 * scans. Its Vite plugin scans the app's own root by itself; everything else the app compiles in —
 * the shared UI package, each plugin's web half (`plugins/<name>/src/web/`) and each domain's
 * (`library/<domain>/src/web/`) — is reached only through an `@source` line of the sheet. A line
 * whose pattern matches no file is not an error to Tailwind: it scans nothing, and every class
 * used only behind it silently leaves the sheet (a wildcard pattern naming directories, such as
 * `plugins/<wildcard>/src/web`, did exactly that, and the Task Manager's wider-screen column
 * widths never applied).
 *
 * Given the sheet compiled the way the app's Vite plugin compiles it, and Tailwind's own scanner
 * built over the sources the sheet declares:
 * - when each declared source is scanned on its own, it finds at least one file;
 * - when the declared sources are scanned together, every TypeScript file of the UI package (bar
 *   the test helpers the sheet excludes), of every plugin web half and of every domain web half is
 *   among the scanned files, but for the tests beside them;
 * - when the app's own root is scanned with them, no test or spec is among the scanned files.
 */
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, expectEveryRootScanned, scanSources } from "./helpers/roots";

const ENTRY = fileURLToPath(new URL("../src/styles.css", import.meta.url));

/** Tests and the UI package's test helpers: the sheet leaves them out on purpose (`@source not`). */
const isTest = (id: string): boolean =>
  id.startsWith("packages/ui/src/testing/") || /\/(test|e2e)\/|\.(test|spec)\./.test(id);

interface Source {
  readonly base: string;
  readonly pattern: string;
  readonly negated: boolean;
}

/** The sources the sheet declares, as the compiler reads them from its `@source` lines. */
async function declaredSources(): Promise<readonly Source[]> {
  const compiler = await compile(readFileSync(ENTRY, "utf8"), {
    base: dirname(ENTRY),
    onDependency: () => {},
  });
  return compiler.sources;
}

/** A scanned file named by its repo path, in forward slashes on every OS. */
const repoRoot = realpathSync(REPO_ROOT);
const repoId = (path: string): string =>
  relative(repoRoot, realpathSync(path)).replaceAll("\\", "/");

function scannedFiles(sources: readonly Source[]): Set<string> {
  const scanner = new Scanner({ sources: [...sources] });
  scanner.scan();
  return new Set(scanner.files.map(repoId));
}

describe("the Web App stylesheet's sources", () => {
  it("finds files behind every source the sheet declares", async () => {
    const sources = await declaredSources();
    const positive = sources.filter((source) => !source.negated);
    const negated = sources.filter((source) => source.negated);
    expect(positive.length).toBeGreaterThan(0);
    const empty = positive
      .filter((source) => scannedFiles([source, ...negated]).size === 0)
      .map((source) =>
        relative(REPO_ROOT, join(source.base, source.pattern)).replaceAll("\\", "/"),
      );
    expect(
      empty,
      "An @source pattern in packages/web/src/styles.css matches no file, so Tailwind scans " +
        "nothing behind it; a wildcard pattern must name files (…/src/web/**/*.{ts,tsx}).",
    ).toEqual([]);
  });

  it("scans every file of the UI package, the plugin web halves and the domain web halves", async () => {
    const scanned = scannedFiles(await declaredSources());
    const scan = scanSources([".ts", ".tsx"]);
    expectEveryRootScanned(scan);
    const missed = scan.files
      .filter((file) => file.root !== "web" && !isTest(file.id))
      .map((file) => file.id)
      .filter((id) => !scanned.has(id));
    expect(missed, "files the app compiles in that the stylesheet never scans").toEqual([]);
  });

  it("scans no test, so that a class named only by one stays out of the app", async () => {
    // The Vite plugin adds the app's own root like this.
    const root = { base: join(REPO_ROOT, "packages/web"), pattern: "**/*", negated: false };
    const scanned = [...scannedFiles([root, ...(await declaredSources())])];
    expect(scanned).toContain("packages/web/src/main.tsx");
    expect(scanned.filter(isTest)).toEqual([]);
  });
});
