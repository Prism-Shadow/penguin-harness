/** The size of a repository: of this one counted at build, of the others from a snapshot. */
import fs from "node:fs";
import path from "node:path";
import type { MapNode } from "../types";

/** The place of the repository the map is built in. */
export const THIS_REPOSITORY = "repositories/penguin-harness";

export const REPOSITORIES_FILE = "packages/docs/map/repositories.json";

/** `map/repositories.json`, written by `map:measure-repositories`. */
export interface RepositorySnapshot {
  /** `YYYY-MM-DD`. */
  measured: string;
  /** By the last part of the place's id. */
  repositories: Record<string, { commit: string; lines: number }>;
}

export const readRepositorySnapshot = (repo: string): RepositorySnapshot =>
  JSON.parse(fs.readFileSync(path.join(repo, REPOSITORIES_FILE), "utf8")) as RepositorySnapshot;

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
 * Lines with something on them in the source files among `files`, tests left out: the rule a
 * library's size follows, for repositories with more languages and other folders.
 */
export const countSource = (root: string, files: readonly string[]): number =>
  files
    .filter(isSource)
    .map((file) => path.join(root, file))
    .filter((file) => fs.lstatSync(file).isFile())
    .reduce(
      (all, file) =>
        all +
        fs
          .readFileSync(file, "utf8")
          .split("\n")
          .filter((line) => line.trim() !== "").length,
      0,
    );

/**
 * The written wires in two parts: those to another repository (`repository:<name>`), which the page
 * shows in its tree of repositories, and the others, which hang from the trees of this one.
 */
export function repositoryWires(
  nodes: readonly MapNode[],
  written: ReadonlyMap<string, readonly string[]>,
  errors: string[],
): { elsewhere: Map<string, string[]>; written: Map<string, string[]> } {
  const kinds = new Map(nodes.map(({ id, kind }) => [id, kind]));
  const elsewhere = new Map<string, string[]>();
  const rest = new Map<string, string[]>();
  for (const [id, wires] of written) {
    const names = wires.flatMap((wire) => /^repository:(.+)$/.exec(wire)?.[1] ?? []);
    if (names.length > 0) elsewhere.set(id, names);
    rest.set(
      id,
      wires.filter((wire) => !wire.startsWith("repository:")),
    );
    if (names.length > 0 && kinds.get(id) !== "capability")
      errors.push(`${id}: only a capability has a wire to a repository`);
    for (const name of names)
      if (kinds.get(`repositories/${name}`) !== "repository")
        errors.push(`${id}: there is no repository ${name} on the map`);
  }
  return { elsewhere, written: rest };
}
