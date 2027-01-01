/** Lines of code, by one rule for every folder of the repository. */
import fs from "node:fs";
import path from "node:path";

const CODE = /\.(?:[cm]?[jt]sx?|py|go|rs|astro|vue|svelte)$/;
const NOT_SOURCE = [
  // Types without code, and tests.
  /\.d\.[cm]?ts$/,
  /\.(?:test|spec)\.[^/]+$/,
  /(?:^|\/)(?:tests?|__tests__|e2e|fixtures)\//,
  /(?:^|\/)(?:test_[^/]+|[^/]+_test|conftest)\.(?:py|go)$/,
  // Built, or somebody else's.
  /(?:^|\/)(?:dist|build|vendor|vendored|third_party|node_modules)\//,
  /\.(?:min|bundle|gen)\.[cm]?js$/,
  /\/assets\/[^/]+-[\w-]{8}\.js$/,
];

export const isSource = (file: string): boolean =>
  CODE.test(file) && !NOT_SOURCE.some((pattern) => pattern.test(file));

/**
 * The source files among `files`, links left out, each with its lines that have something on them:
 * the rule a library's size follows, for more languages and folders. Tests are left out.
 */
export const linesOf = (repo: string, files: readonly string[]): Map<string, number> =>
  new Map(
    files
      .filter((file) => isSource(file) && fs.lstatSync(path.join(repo, file)).isFile())
      .map((file) => [
        file,
        fs
          .readFileSync(path.join(repo, file), "utf8")
          .split("\n")
          .filter((line) => line.trim() !== "").length,
      ]),
  );
