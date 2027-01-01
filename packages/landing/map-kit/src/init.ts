/** The first `map.json`: what the repository says by itself, and an empty place for all the rest. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { plain } from "./input";
import { trackedFiles } from "./lines";

const read = (root: string, file: string): string => {
  try {
    return fs.readFileSync(path.join(root, file), "utf8");
  } catch {
    return "";
  }
};

function remoteOf(root: string): string | null {
  try {
    const remote = execFileSync("git", ["-C", root, "remote", "get-url", "origin"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    // Without what somebody may have written before the host: a name or a token.
    const found =
      /^(?:https?:\/\/(?:[^@/]+@)?|(?:ssh:\/\/)?[^@/]+@)([^/:]+)(?::\d+)?[/:](.+?)(?:\.git)?\/?$/.exec(
        remote,
      );
    return found && `https://${found[1]}/${found[2]}`;
  } catch {
    return null;
  }
}

interface Found {
  name: string;
  url: string | null;
  /** The commands the package installs: name -> how to run it here. */
  bins: [name: string, run: string[]][];
  skills: string[];
  always: string[];
}

export function find(root: string): Found {
  const files = trackedFiles(root);
  let manifest: { name?: string; bin?: string | Record<string, string> } = {};
  try {
    manifest = JSON.parse(read(root, "package.json"));
  } catch {
    // No package.json, or one that is not to be read.
  }
  const python = read(root, "pyproject.toml");
  const url = remoteOf(root);
  const name =
    manifest.name?.replace(/^@[^/]+\//, "") ??
    /^\[project\][^[]*?^name\s*=\s*["']([^"']+)/ms.exec(python)?.[1] ??
    url?.split("/").at(-1) ??
    path.basename(root);
  const bin = typeof manifest.bin === "string" ? { [name]: manifest.bin } : (manifest.bin ?? {});
  const scripts = /^\[project\.scripts\]\n((?:(?!\[).*\n?)*)/m.exec(python)?.[1] ?? "";
  return {
    name,
    url,
    bins: [
      ...Object.entries(bin).map(([one, file]): Found["bins"][number] => [
        one,
        ["node", plain(file)],
      ]),
      ...[...scripts.matchAll(/^["']?([\w.-]+)["']?\s*=/gm)].map(
        ([, one]): Found["bins"][number] => [one!, [one!]],
      ),
    ],
    skills: files.filter((file) => /(?:^|\/)SKILL\.md$/.test(file)),
    always: files.filter((file) =>
      /^(?:AGENTS|CLAUDE|GEMINI)\.md$|^\.cursorrules$|^\.github\/copilot-instructions\.md$/.test(
        file,
      ),
    ),
  };
}

const list = (texts: readonly string[], indent: string) =>
  texts.length === 0
    ? "[]"
    : `[\n${texts.map((text) => `${indent}  ${JSON.stringify(text)},\n`).join("")}${indent}]`;

export function firstInput(root: string): string {
  const { name, url, bins, skills, always } = find(root);
  // Two names of one program are one CLI.
  const cli = bins
    .filter(([, run], at) => bins.findIndex(([, other]) => `${other}` === `${run}`) === at)
    .map(
      ([one, run]) =>
        `\n    { "name": ${JSON.stringify(one)}, "run": ${JSON.stringify(run)}, "commands": [] },`,
    )
    .join("");
  return `// The Harness Map of ${name}. The fields are explained in the guide beside map-kit.mjs.
// What could be read from the repository is filled in; the rest is empty until you write it.
{
  // ["en"], ["zh"], or both: then every text is { "zh": "…", "en": "…" }.
  "languages": ["en"],
  "project": {
    "name": ${JSON.stringify(name)},
    // One sentence under the title: what it is, for whom.
    "lead": "",
    "url": ${JSON.stringify(url)}
  },

  // The part everything else works with, in the middle of the canvas.
  "core": {
    "title": "",
    // Three steps it repeats, or leave this out.
    // "loop": ["", "", ""],
    "code": []
  },

  // Up to five layers round the core. "place": left, top, inside, bottom, right.
  "layers": [
    // {
    //   "place": "top", "title": "", "link": "",
    //   "modules": [
    //     { "id": "", "title": "", "line": "", "icon": "", "code": [],
    //       "data": [], "commands": [], "skills": [],
    //       "documents": { "person": null, "developer": null, "agent": null } }
    //   ]
    // }
  ],

  // Tracked code that is not the project's own work, such as demos.
  "leaveOut": [],
  // Code of the project that \`measure\` leaves out by its name or place.
  "count": [],
  // The folder it keeps its data in, after a fresh start and one typical use; null if there is none.
  // { "folder": "~/.${name}", "when": "after one run" }
  "data": null,
  // The commands whose help is counted, a subcommand after its command: "config set".
  "cli": [${cli}${cli ? "\n  " : ""}],
  "skills": ${list(skills, "  ")},
  // Read by an Agent in every session.
  "always": ${list(always, "  ")},
  // Plugins, integrations or adapters it ships with, by group; null if there are none.
  "plugins": null,
  // The project's other repositories.
  "repositories": [],

  // Three to five, confirmed by the user before anything is measured.
  "scenarios": [],
  // What it fetches from outside when it is installed or run, and its mirrors.
  "downloads": []
}
`;
}
