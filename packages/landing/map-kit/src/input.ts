/** `harness-map/map.json`: what an Agent writes of a project, and everything else is measured. */
import fs from "node:fs";
import path from "node:path";
import type { Metric } from "../../src/lib/map/metrics";

export const FOLDER = "harness-map";
export const INPUT = `${FOLDER}/map.json`;

/** One text for the reader, or one for each of the two languages. */
export type Words = string | { zh: string; en: string };
export type Language = "zh" | "en";

/** Where a layer stands: around the core, or in it. */
export const PLACES = ["left", "top", "inside", "bottom", "right"] as const;
export type Place = (typeof PLACES)[number];

/** Who reads a document: a person who uses it, a coding agent that changes it, one that uses it. */
export const READERS = ["person", "developer", "agent"] as const;
export type Reader = (typeof READERS)[number];

/** Paths and commands of the project, whatever they belong to. */
export interface Owned {
  /** Files and folders. */
  code?: string[];
  /** Places in the data folder. */
  data?: string[];
  /** Commands of the CLI, without its name. */
  commands?: string[];
  /** Paths of a `SKILL.md`, or of a file that is always read. */
  skills?: string[];
}

export interface ModuleInput extends Owned {
  id: string;
  title: Words;
  /** What it is for: shown on hover. */
  line: Words;
  icon?: string;
  /** Paths, with a `#section` where it is only a part of one, or addresses. `null`: missing. */
  documents: Record<Reader, string | null>;
}

export interface LayerInput {
  place: Place;
  title: Words;
  /** The word on the line to the core. */
  link?: Words;
  modules: ModuleInput[];
}

export interface CliInput {
  name: string;
  /** The program and its first arguments. */
  run: string[];
  /** Without the name, a subcommand after its command: `config set`. */
  commands: string[];
  /** What prints the help, after the command. */
  help?: string[];
}

export interface PluginInput extends Owned {
  title: Words;
}

export interface ScenarioInput {
  id: string;
  title: Words;
  line: Words;
  needs?: Words;
  steps: { do: Words; see: Words }[];
  cleanUp?: Words;
  metrics: Record<Metric, { name: Words; unit: Words; better: "higher" | "lower" }>;
  measured?: { version: string; date: string; runs: Partial<Record<Metric, number>>[] }[];
  how?: Words;
}

export interface RepositoryInput {
  name: string;
  url: string | null;
  icon?: string;
  /** What one does for the other, in a word or two: both by name, one of them in the map already. */
  relation: { from: string; to: string; label: Words };
}

export interface MapInput {
  languages: Language[];
  project: { name: string; lead: Words; url: string | null };
  core: Owned & { title: Words; loop?: Words[] };
  layers: LayerInput[];
  /** Files that are no code of the project: demos, generated ones without a sign of it. */
  leaveOut?: string[];
  /** Files that people here wrote, though by their names or places they are left out. */
  count?: string[];
  data?: { folder: string; when: Words } | null;
  cli?: CliInput[];
  skills?: string[];
  always?: string[];
  plugins?: {
    title: Words;
    from?: Words;
    groups: { title: Words; plugins: PluginInput[] }[];
  } | null;
  repositories?: RepositoryInput[];
  scenarios: ScenarioInput[];
  /** What the project fetches from outside. Of the two, the line of code that shows it. */
  downloads?: { title: Words; origin: Words; mirror: string | null; fallback: string | null }[];
}

/** JSON as people write it: with comments and a comma behind the last entry. */
export function parseJson(text: string): unknown {
  // A string is matched first, so what looks like a comment within one is left alone.
  const bare = text
    .replace(
      /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
      (_, string?: string) => string ?? "",
    )
    .replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, string?: string) => string ?? "");
  return JSON.parse(bare);
}

export function readInput(root: string): MapInput {
  const file = path.join(root, INPUT);
  if (!fs.existsSync(file))
    throw new Error(`${INPUT} is not there. Run \`init\` in the root of the project first.`);
  try {
    return parseJson(fs.readFileSync(file, "utf8")) as MapInput;
  } catch (error) {
    throw new Error(`${INPUT} cannot be read: ${(error as Error).message}`);
  }
}

/** `src/` and `./src` are the folder `src`. */
export const plain = (place: string): string =>
  path.posix.normalize(place.replaceAll("\\", "/")).replace(/\/+$/, "") || ".";

/** Whether a file is this place or lies in it. */
export const isIn = (file: string, place: string): boolean =>
  place === "." || file === place || file.startsWith(`${place}/`);

/** Every module, with the layer it stands in. */
export const modulesOf = ({ layers = [] }: Partial<MapInput>) =>
  layers.flatMap(({ place, modules = [] }) => modules.map((module) => ({ place, module })));

/** Of the places that hold it, the longest; so a folder of one module may hold a part of another. */
export function ownerOf<T>(file: string, places: ReadonlyMap<string, T>): T | undefined {
  for (let at = file; ; at = at.slice(0, at.lastIndexOf("/"))) {
    const owner = places.get(at);
    if (owner !== undefined) return owner;
    if (!at.includes("/")) return places.get(".");
  }
}
