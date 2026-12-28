/** Resolves the references a content file makes into the code (`FactRef`, `CodeRef`). */
import fs from "node:fs";
import path from "node:path";
import type { ExtractedData } from "../../../references/src/types";
import type { CodePlace, CodeRef, Fact, FactRef, MapNode, NodeKind, Text } from "../types";
import { findInFile } from "./source";
import type { SourceCache } from "./source";
import type { Workspace } from "./workspaces";

/** Counts that come from the code; every other name counts the map's places of one kind. */
export type CodeCount =
  "libraries" | "packages" | "plugins" | "commands" | "dependencies" | "skills";

const KIND_COUNTS: Record<string, NodeKind> = {
  scenarios: "scenario",
  entrances: "entrance",
  capabilities: "capability",
  defaults: "default",
  standards: "standard",
  principles: "principle",
  stages: "stage",
  docs: "doc",
  repositories: "repository",
};

/** How `text` may word a number: `{}` is the value as written, the others convert it. */
const UNITS: Record<string, (value: number) => number> = {
  "": (value) => value,
  seconds: (ms) => ms / 1000,
  minutes: (ms) => ms / 60_000,
  hours: (ms) => ms / 3_600_000,
  days: (ms) => ms / 86_400_000,
  KB: (bytes) => bytes / 1024,
  MB: (bytes) => bytes / 1024 ** 2,
  GB: (bytes) => bytes / 1024 ** 3,
  "%": (ratio) => ratio * 100,
};

export class MapReferenceError extends Error {}

function wordValue(value: unknown): Text {
  if (typeof value === "boolean") return value ? { zh: "开", en: "on" } : { zh: "关", en: "off" };
  if (typeof value === "number" || typeof value === "string")
    return { zh: String(value), en: String(value) };
  if (Array.isArray(value) && value.length > 0 && value.every((item) => typeof item !== "object"))
    return { zh: value.join("、"), en: value.join(", ") };
  throw new MapReferenceError("is not a number, a string, a switch or a list of them");
}

function wordFact(value: unknown, text: Text | undefined): Text {
  if (text === undefined) return wordValue(value);
  const fill = (template: string, plain: string) =>
    template.replace(/\{([^}]*)\}/g, (_, unit: string) => {
      if (unit === "") return plain;
      const convert = UNITS[unit];
      if (convert === undefined || typeof value !== "number")
        throw new MapReferenceError(`cannot be worded as {${unit}}`);
      return String(Number(convert(value).toFixed(2)));
    });
  // A text without a placeholder says the value in words of its own, so it could outlive it.
  if (!/\{[^}]*\}/.test(text.zh) || !/\{[^}]*\}/.test(text.en))
    throw new MapReferenceError("has a `text` without a {} for the value");
  // Only a template that shows the value as written needs it to be one that can be.
  const plain = /\{\}/.test(text.zh + text.en) ? wordValue(value) : { zh: "", en: "" };
  return { zh: fill(text.zh, plain.zh), en: fill(text.en, plain.en) };
}

export interface FactContext {
  repo: string;
  data: ExtractedData;
  workspaces: readonly Workspace[];
  counts: Record<CodeCount, number>;
  /** The whole map, for counts of places. */
  nodes: readonly Pick<MapNode, "id" | "parent" | "kind" | "status">[];
}

export class FactResolver {
  private readonly cache: SourceCache = new Map();

  constructor(private readonly context: FactContext) {}

  /** Throws a `MapReferenceError` naming the key when the code has no such thing. */
  fact(ref: FactRef): Fact {
    try {
      const { value, ...place } = this.read(ref.from);
      return { label: ref.label, value: wordFact(value, ref.text), ...place };
    } catch (error) {
      if (!(error instanceof MapReferenceError)) throw error;
      throw new MapReferenceError(`${ref.from} ${error.message}`);
    }
  }

  code(ref: CodeRef): CodePlace {
    const file = this.existing(ref.path);
    if (ref.symbol === undefined) return ref;
    if (!fs.statSync(file).isFile())
      throw new MapReferenceError(`${ref.path} is a directory and cannot hold ${ref.symbol}`);
    const found = findInFile(file, ref.symbol, this.cache);
    if (found === undefined) throw new MapReferenceError(`${ref.path} has no ${ref.symbol}`);
    return { ...ref, line: found.line };
  }

  private existing(relative: string): string {
    const file = path.join(this.context.repo, relative);
    if (path.isAbsolute(relative) || relative.split("/").includes("..") || !fs.existsSync(file))
      throw new MapReferenceError(`${relative} does not exist`);
    return file;
  }

  private read(from: string): { value: unknown; path?: string; line?: number } {
    const colon = from.indexOf(":");
    const argument = from.slice(colon + 1);
    switch (from.slice(0, colon)) {
      case "value":
        return this.value(argument);
      case "env":
        return this.env(argument);
      case "count":
        return this.count(argument);
      case "route":
        return this.route(argument);
      case "version":
        return this.version(argument);
      default:
        throw new MapReferenceError("names no extractor");
    }
  }

  private value(argument: string) {
    const [file = "", name = ""] = argument.split("#", 2);
    if (name === "") throw new MapReferenceError("names no constant after #");
    const found = findInFile(this.existing(file), name, this.cache);
    if (found === undefined) throw new MapReferenceError("is not declared there");
    if (!("value" in found))
      throw new MapReferenceError("is not a constant; name the literal it is computed from");
    return { value: found.value, path: file, line: found.line };
  }

  /** Where the variable is read: `process.env.NAME`, or its name as a string or a key. */
  private env(name: string) {
    const reads = [
      new RegExp(`env\\??\\.${name}\\b`),
      new RegExp(`env\\[["']${name}["']\\]`),
      new RegExp(`["'\`]${name}["'\`]`),
      new RegExp(`\\b${name}\\b`),
    ];
    const files = this.files();
    for (const pattern of reads) {
      for (const [file, text] of files) {
        const at = text.split("\n").findIndex((line) => pattern.test(line) && !/^\s*\*/.test(line));
        if (at >= 0) return { value: name, path: file, line: at + 1 };
      }
    }
    throw new MapReferenceError("is read nowhere");
  }

  private sources: [string, string][] | undefined;
  private files(): [string, string][] {
    return (this.sources ??= [
      ...new Set(
        ["library", "packages", "plugins"].flatMap((root) =>
          fs
            .globSync(`${root}/*/src/**/*.{ts,tsx,mjs}`, { cwd: this.context.repo })
            .map((file) => file.split(path.sep).join("/")),
        ),
      ),
    ]
      .filter((file) => !file.includes(".test."))
      .sort()
      .map((file) => [file, fs.readFileSync(path.join(this.context.repo, file), "utf8")]));
  }

  private count(what: string) {
    const { counts, nodes, repo } = this.context;
    if (what in counts) return { value: counts[what as CodeCount] };
    const kind = KIND_COUNTS[what];
    if (kind !== undefined)
      return {
        value: nodes.filter((node) => node.kind === kind && node.status !== "planned").length,
      };
    if (what.startsWith("children:")) {
      const id = what.slice("children:".length);
      if (!nodes.some((node) => node.id === id)) throw new MapReferenceError("is not on the map");
      return {
        value: nodes.filter((node) => node.parent === id && node.status !== "planned").length,
      };
    }
    if (what.startsWith("files:")) {
      const pattern = what.slice("files:".length);
      const hits = fs
        .globSync(pattern, {
          cwd: repo,
          exclude: (name) => ["node_modules", "dist"].includes(path.basename(name)),
        })
        .filter((file) => fs.statSync(path.join(repo, file)).isFile());
      if (hits.length === 0) throw new MapReferenceError("matches no file");
      return { value: hits.length };
    }
    throw new MapReferenceError("is not a known count");
  }

  private route(prefix: string) {
    for (const group of this.context.data.httpContribs) {
      if (group.entries.some((entry) => entry.prefix === prefix))
        return { value: prefix, path: group.file, line: group.line };
    }
    throw new MapReferenceError("is registered by no module");
  }

  private version(what: string) {
    const file = what === "release" ? "package.json" : `${what.replace(/^package:/, "")}`;
    if (what === "release") return this.value(`${file}#version`);
    const workspace = this.context.workspaces.find(
      (item) => item.dir === file || (item.root === "packages" && item.short === file),
    );
    if (workspace === undefined) throw new MapReferenceError("names no package");
    return this.value(`${workspace.dir}/package.json#version`);
  }
}
