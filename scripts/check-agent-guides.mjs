#!/usr/bin/env node
/**
 * Fails when what a coding agent reads before it changes the UI names something that isn't there:
 * AGENTS.md, CLAUDE.md, and the two guides, penguin-kit and penguin-harness-frontend. A guide that
 * sends an agent to a file that was moved is worse than none. (penguin-kit's reference pages are
 * generated from the kit's site, whose own checks hold their links; the files and commands in them
 * are mostly the sample data of an example.)
 *
 *   node scripts/check-agent-guides.mjs
 *
 * What it looks up, in inline code, code blocks and links:
 * - a path. One that starts at a folder of the root must be a file or a folder git tracks; a shorter
 *   one with a file's ending (`src/web/strings.ts`) must be the end of a tracked path. `*`, `**` and
 *   `<placeholder>` stand for any name, and must match something;
 * - `node <script>`, with its `--options`: the script's source must name each of them;
 * - `pnpm <script>` and `pnpm --filter <package> <script>`, against the package.json they run in;
 * - a package under @prismshadow/, "the `x` skill", an `@file` import, and a link with its #heading.
 *
 * Paths outside the repository (`~/…`, `/…`) are not looked up. Nor are the names of components and
 * functions, a section named in prose, or whether a file is the right one: a reviewer reads those.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, readlinkSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The pages read (a folder: its Markdown). Every page must name something this can look up. */
export const GUIDES = [
  "AGENTS.md",
  "CLAUDE.md",
  "packages/kit/skills/penguin-kit/SKILL.md",
  ".agents/skills/penguin-harness-frontend/",
];

/** Named though it isn't there, and why. */
const ABSENT = new Map([
  ["design/AGENTS.md", "a private link in some maintainers' checkouts"],
  ["components.json", "the kit's guide says there is none"],
]);

const ENDING = /\.(?:cjs|css|html|js|json|md|mdx|mjs|mts|sh|ts|tsx|yaml|yml)$/;
/** What pnpm does itself, so no package.json has it. */
const PNPM = new Set([
  "add",
  "dlx",
  "exec",
  "install",
  "link",
  "rebuild",
  "remove",
  "update",
  "why",
]);

const escape = (text) => text.replace(/[.+^${}()|[\]\\]/g, "\\$&");

/** The test for a named path: `<x>` and `*` stay within one folder's name, `**` crosses folders. */
function pattern(named, start, end) {
  const source = named
    .split(/(<[^>]*>|\*\*\/?|\*)/)
    .map((part) =>
      part.startsWith("**") ? ".*" : part === "*" || /^<.*>$/.test(part) ? "[^/]*" : escape(part),
    )
    .join("");
  return new RegExp(start + source + end);
}

/** The heading ids of a Markdown page, as GitHub writes them. */
export function headings(markdown) {
  const seen = new Map();
  const ids = new Set();
  for (const [, title] of withoutBlocks(markdown).matchAll(/^#{1,6} +(.+?) *#*$/gm)) {
    const id = title
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}_ -]/gu, "")
      .replaceAll(" ", "-");
    const count = seen.get(id) ?? 0;
    seen.set(id, count + 1);
    ids.add(count === 0 ? id : `${id}-${count}`);
  }
  return ids;
}

const BLOCK = /^( *)(```+|~~~+)[^\n]*\n([\s\S]*?)^ *\2 *$/gm;
const withoutBlocks = (markdown) => markdown.replace(BLOCK, (block) => block.replace(/[^\n]/g, ""));

/**
 * What is wrong in one page.
 *
 * @param {string} page its path from the root
 * @param {string} markdown
 * @param {{ files: string[], packages: Map<string, { dir: string, scripts: string[] }>,
 *   read: (path: string) => string }} repo every tracked path; the workspace's packages by name,
 *   the root as ""; and a tracked file's text
 * @returns {{ checked: number, problems: string[] }}
 */
export function checkPage(page, markdown, repo) {
  const tops = new Set(repo.files.map((file) => file.split("/")[0]));
  const problems = [];
  let checked = 0;
  const lineOf = (index) => markdown.slice(0, index).split("\n").length;
  const fail = (index, text) => problems.push(`${page}:${lineOf(index)}: ${text}`);

  /** `dir`: the package a command runs in, whose files it names from there. */
  const path = (word, index, dir = "") => {
    // Without the line or the heading behind the file's name.
    const named = word.replace(/(?::\d+(?:-\d+)?|#[\w-]*)$/, "").replace(/\/$/, "");
    const fromRoot = tops.has(named.split("/")[0]);
    if (ABSENT.has(named) || !(ENDING.test(named) || (fromRoot && named.includes("/")))) return;
    checked += 1;
    const test = fromRoot ? pattern(named, "^", "(?:/|$)") : pattern(named, "(?:^|/)", "$");
    if (!repo.files.some((file) => test.test(file) || file === posix.join(dir, named)))
      fail(index, `${named} doesn't exist`);
  };

  /** Checks what a command runs, and returns the folder it runs in. */
  const command = (line, index) => {
    const words = line.split(/\s+/);
    while (/^[A-Z_]+=/.test(words[0] ?? "")) words.shift();
    let at = { dir: "", scripts: repo.packages.get("")?.scripts ?? [] };
    if (words[0] === "pnpm") {
      words.shift();
      if (words[0] === "--filter") {
        const name = words[1] ?? "";
        words.splice(0, 2);
        checked += 1;
        at = repo.packages.get(name);
        if (!at) {
          fail(index, `no package is called ${name}`);
          return "";
        }
      }
      if (words[0] === "run") words.shift();
      if (words[0] === "exec") words.shift();
      else {
        const script = words[0] ?? "";
        if (script === "" || script.startsWith("-") || PNPM.has(script)) return at.dir;
        checked += 1;
        if (!at.scripts.includes(script))
          fail(index, `${at.dir || "the root"} has no script "${script}"`);
        return at.dir;
      }
    }
    const script = posix.join(at.dir, words[1] ?? "");
    if (words[0] !== "node" || !repo.files.includes(script)) return at.dir;
    const source = repo.read(script);
    for (const word of words.slice(2)) {
      const option = /^--[a-z][\w-]*/.exec(word)?.[0];
      if (!option) continue;
      checked += 1;
      if (!source.includes(option)) fail(index, `${script} has no ${option}`);
    }
    return at.dir;
  };

  const code = (text, index) => {
    const dir = /^(?:[A-Z_]+=\S+ +)*(?:node|pnpm) /.test(text) ? command(text, index) : "";
    for (const word of text.matchAll(/[^\s,;"'`()]+/g)) {
      const name = /^@prismshadow\/[\w-]+/.exec(word[0])?.[0];
      if (name) {
        checked += 1;
        if (!repo.packages.has(name)) fail(index, `no package is called ${name}`);
      } else if (/^[\w.@<*-][\w.@<>*/#:-]*$/.test(word[0])) path(word[0], index, dir);
    }
  };

  for (const block of markdown.matchAll(BLOCK)) {
    let index = block.index + block[0].indexOf("\n") + 1;
    // Example code imports what a reader's own file would; only a shell's lines are commands.
    const shell = /^ *(?:```+|~~~+) *(?:sh|bash|shell)\b/.test(block[0]);
    for (const line of block[3].split("\n")) {
      if (shell) code(line.replace(/\s#\s.*$/, "").trim(), index);
      index += line.length + 1;
    }
  }

  const prose = withoutBlocks(markdown);
  for (const span of prose.matchAll(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g)) {
    code(span[2].replace(/\s+/g, " ").trim(), span.index);
    if (/^ skill\b/.test(prose.slice(span.index + span[0].length))) {
      checked += 1;
      if (!repo.files.some((file) => file.endsWith(`/skills/${span[2]}/SKILL.md`)))
        fail(span.index, `no skill is called ${span[2]}`);
    }
  }
  for (const imported of prose.matchAll(/^@(\S+)$/gm)) path(imported[1], imported.index);
  for (const link of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(?:[a-z]+:|\/)/.test(link[1])) continue;
    const [file, hash] = link[1].split("#");
    const target = file === "" ? page : posix.join(posix.dirname(page), decodeURI(file));
    checked += 1;
    if (!repo.files.some((each) => each === target || each.startsWith(`${target}/`)))
      fail(link.index, `the link to ${link[1]} leads nowhere`);
    else if (hash && target.endsWith(".md") && !headings(repo.read(target)).has(hash))
      fail(link.index, `${target} has no heading #${hash}`);
  }
  return { checked, problems };
}

/** Everything `checkPage` looks up, from the checkout at `root`. */
export function repository(root) {
  const read = (path) => readFileSync(join(root, path), "utf8");
  const listed = execFileSync("git", ["ls-files", "-s", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  const files = [];
  const links = [];
  for (const entry of listed.split("\0").filter(Boolean)) {
    const [mode, , , path] = /^(\d+) (\w+) (\d+)\t(.*)$/s.exec(entry).slice(1);
    files.push(path);
    if (mode === "120000") links.push(path);
  }
  // A folder a link points to is there under the link's name too.
  for (const link of links) {
    const target = posix.join(posix.dirname(link), readlinkSync(join(root, link)));
    for (const file of [...files])
      if (file.startsWith(`${target}/`)) files.push(link + file.slice(target.length));
  }
  const packages = new Map();
  for (const file of files) {
    if (!/(?:^|\/)package\.json$/.test(file) || file.startsWith(".")) continue;
    const { name, scripts = {} } = JSON.parse(read(file));
    const dir = file === "package.json" ? "" : posix.dirname(file);
    packages.set(dir === "" ? "" : name, { dir, scripts: Object.keys(scripts) });
  }
  return { files, packages, read };
}

/** The guides of a repository: every problem, a page with nothing to look up being one. */
export function checkGuides(repo, guides = GUIDES) {
  const problems = [];
  let checked = 0;
  for (const guide of guides) {
    const pages = repo.files.filter(
      (file) =>
        file === guide || (guide.endsWith("/") && file.startsWith(guide) && file.endsWith(".md")),
    );
    if (pages.length === 0) problems.push(`${guide}: there is no such page`);
    for (const page of pages) {
      const result = checkPage(page, repo.read(page), repo);
      problems.push(...result.problems);
      checked += result.checked;
      if (result.checked === 0)
        problems.push(`${page}: nothing to look up was found, so nothing was checked`);
    }
  }
  return { checked, problems };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { checked, problems } = checkGuides(
    repository(resolve(dirname(fileURLToPath(import.meta.url)), "..")),
  );
  for (const problem of problems) console.error(problem);
  console.log(`agent guides: ${checked} names looked up, ${problems.length} problems`);
  if (problems.length > 0) {
    console.error(
      "A name that is right though git doesn't track it goes into ABSENT, with its reason.",
    );
    process.exit(1);
  }
}
