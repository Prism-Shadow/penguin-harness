// What the project in the Workspace is built with, read off its manifests, so that a look with the
// web checks what is in use there and not whatever the user's words bring to mind. Only names and
// versions of public packages: a scoped or a private one may name the user's company, and what is
// told here may be looked up.
import path from "node:path";
import { readJson, readText } from "./files.mjs";
import { refusal } from "./private.mjs";

const MOST = 40;
const VERSION = /^[\^~>=<v ]*\d+(?:\.[\dx*]+)*[^\s/:]*$/;
/** A version as it stands in a manifest, or none when it is a range of several or something else. */
const plain = (version) => (typeof version === "string" && VERSION.test(version) ? version : "");

function node(workspace) {
  const manifest = readJson(path.join(workspace, "package.json"));
  if (!manifest) return [];
  const found = [["Node.js", plain(manifest.engines?.node)]];
  // With a registry of their own, any package may be theirs.
  const registry = /^[ \t]*registry[ \t]*=[ \t]*(\S+)/m.exec(
    readText(path.join(workspace, ".npmrc")) ?? "",
  )?.[1];
  if (registry && !registry.includes("registry.npmjs.org")) return found;
  return [...found, ...Object.entries({ ...manifest.dependencies, ...manifest.devDependencies })];
}

function python(workspace) {
  const project = readText(path.join(workspace, "pyproject.toml")) ?? "";
  const listed = readText(path.join(workspace, "requirements.txt")) ?? "";
  const needs = /^requires-python[ \t]*=[ \t]*["']([^"']+)["']/m.exec(project)?.[1];
  const found = needs || listed || project ? [["Python", plain(needs)]] : [];
  if (/^[ \t]*--?(?:extra-)?i(?:ndex-url)?\b/m.test(listed)) return found;
  const block = /^dependencies[ \t]*=[ \t]*\[([\s\S]*?)^\]/m.exec(project)?.[1] ?? "";
  const lines = [
    ...listed.split("\n"),
    ...[...block.matchAll(/["']([^"']+)["']/g)].map((m) => m[1]),
  ];
  return [
    ...found,
    ...lines.flatMap((line) => {
      const m = /^[ \t]*([A-Za-z][\w.-]*)(?:\[[^\]]*\])?[ \t]*([=<>~!]=?=?[ \t]*[\d.*]+)?/.exec(
        line,
      );
      return m && !/@|:\/\//.test(line) ? [[m[1], m[2] ?? ""]] : [];
    }),
  ];
}

function rust(workspace) {
  const text = readText(path.join(workspace, "Cargo.toml"));
  if (!text) return [];
  const block = /^\[dependencies\][^\n]*\n([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(text)?.[1] ?? "";
  return [
    ["Rust", /^rust-version[ \t]*=[ \t]*"([^"]+)"/m.exec(text)?.[1] ?? ""],
    ...[
      ...block.matchAll(/^([\w-]+)[ \t]*=[ \t]*(?:"|\{[^}\n]*?version[ \t]*=[ \t]*")([^"]+)"/gm),
    ].map((m) => [m[1], m[2]]),
  ];
}

const go = (workspace) => {
  const text = readText(path.join(workspace, "go.mod"));
  return text ? [["Go", /^go[ \t]+([\d.]+)/m.exec(text)?.[1] ?? ""]] : [];
};

/** The official images the Dockerfile starts from; any other is somebody's. */
const images = (workspace) =>
  [
    ...(readText(path.join(workspace, "Dockerfile")) ?? "").matchAll(
      /^FROM[ \t]+(?:--\S+[ \t]+)*([a-z][\w.-]*)(?::([\w.-]+))?(?=\s|$)/gim,
    ),
  ]
    .filter((m) => m[2])
    .map((m) => [`${m[1]} image`, m[2]]);

/** `["Node.js >=24", "sharp ^0.34.2"]`; `names` are the private words, which none of them has. */
export function usesOf(workspace, names) {
  if (!workspace) return [];
  const found = [node, python, rust, go, images]
    .flatMap((read) => read(workspace))
    .filter(
      ([name, version]) =>
        !name.startsWith("@") &&
        (!version || name.endsWith(" image") || VERSION.test(version)) &&
        !refusal(name, names, []),
    )
    .map(([name, version]) => `${name} ${version}`.trim());
  return [...new Set(found)].slice(0, MOST);
}
