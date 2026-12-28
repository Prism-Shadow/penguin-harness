// The Workspace the subagents of a run work in: a copy of the user's as it was before anybody
// began. The files of the first result go into the real one as soon as they are there, and whoever
// makes another version, writes tests or works out what is right must not see them; a brief that
// forbids it is no guarantee, a folder without them is. The harness starts the subagents there
// (`subagent_workspace`), and every brief names it as the user's Workspace.
//
// A Workspace beyond the limit is not copied. The subagents then work in the real one, and the
// files of the first result are not put there before the run is over.
import fs from "node:fs";
import path from "node:path";
import { randomId, readJson, removeFolder, visiblePath, writeJson } from "./files.mjs";
import { runDir } from "./steps.mjs";

/** The most that is copied: a second or two of work, and what a run may take of the disk. */
const MOST_FILES = 5_000;
const MOST_BYTES = 200 * 1024 * 1024;

const inside = (dir, file) => {
  const rel = path.relative(dir, file);
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel));
};
const stamp = (stat) => [stat.size, Math.round(stat.mtimeMs)];

/** Everything below `dir`, links not followed; null when that is beyond the limit. */
function listed(dir) {
  const [dirs, files, links] = [[], [], []];
  let bytes = 0;
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const at = path.join(rel, entry.name);
      if (dirs.length + files.length + links.length > MOST_FILES) return false;
      if (entry.isSymbolicLink()) links.push(at);
      else if (entry.isDirectory()) {
        dirs.push(at);
        if (!walk(at)) return false;
      } else if (entry.isFile()) {
        const stat = fs.lstatSync(path.join(dir, at));
        bytes += stat.size;
        if (bytes > MOST_BYTES) return false;
        files.push({ rel: at, stat });
      }
    }
    return true;
  };
  return walk("") ? { dirs, files, links } : null;
}

function copyFile(from, to, stat) {
  fs.copyFileSync(from, to);
  fs.utimesSync(to, stat.atime, stat.mtime);
}

/** A link stays one: into the copy where it led into the Workspace, else to where it led before. */
function copyLink(from, to, rel, real) {
  const link = path.join(from, rel);
  let target;
  try {
    target = fs.realpathSync(link);
  } catch {
    return;
  }
  const within = inside(real, target);
  const at = within ? path.join(to, path.relative(real, target)) : target;
  try {
    const of = path.join(to, rel);
    const kind = fs.statSync(target).isDirectory() ? "junction" : "file";
    fs.symlinkSync(within && kind === "file" ? path.relative(path.dirname(of), at) : at, of, kind);
  } catch {
    // Windows grants links to files only to some users; such a file is missing in the copy.
  }
}

const manifestFile = (run) => path.join(runDir(run), "workspace.json");

/** Copies the Workspace, before anybody of a run is started: `run.copy` is its folder, or null. */
export function copyWorkspace(run) {
  run.copy = null;
  const from = run.workspace;
  const to = path.join(
    run.scratchpad,
    `workspace-${randomId()}`,
    path.basename(path.resolve(from)) || "workspace",
  );
  try {
    const real = fs.realpathSync(from);
    // It would be copied into itself.
    if (inside(real, fs.realpathSync(run.scratchpad))) return;
    const all = listed(real);
    if (!all) return;
    fs.mkdirSync(to, { recursive: true });
    for (const rel of all.dirs) fs.mkdirSync(path.join(to, rel), { recursive: true });
    for (const { rel, stat } of all.files) copyFile(path.join(real, rel), path.join(to, rel), stat);
    for (const rel of all.links) copyLink(real, to, rel, real);
    const files = Object.fromEntries(all.files.map(({ rel, stat }) => [rel, stamp(stat)]));
    writeJson(manifestFile(run), { files, links: all.links });
    // Whoever works there sees the real path, and may write that into what he makes.
    run.copy = fs.realpathSync.native(to);
  } catch {
    // Something in it cannot be read, or the disk is full: as with one that is too large.
    removeFolder(path.dirname(to));
  }
}

/** Removes the copy of a run that nobody will take up again. */
export function dropCopy(run) {
  if (!run?.copy) return;
  if (removeFolder(path.dirname(run.copy))) run.copy = null;
}

/** The Workspace every brief names, and the one subagents are started in. */
export const workspaceFor = (run) => visiblePath(run.copy ?? run.workspace);
export const subagentWorkspace = (run) =>
  run.copy && fs.existsSync(run.copy) ? { subagent_workspace: run.copy } : {};

/** Text with the copy's path turned into the one the user knows. */
export function inRealWorkspace(run, text) {
  if (!run.copy) return text;
  return [run.copy, visiblePath(run.copy)].reduce(
    (now, dir) =>
      now.replaceAll(dir, dir === run.copy ? run.workspace : visiblePath(run.workspace)),
    text,
  );
}
/** The same in the files somebody has handed in: a program may name what it reads by its full path. */
export function realWorkspaceIn(run, dir, files) {
  if (!run.copy) return;
  const bytes = (text) => Buffer.from(text, "utf8").toString("latin1");
  for (const rel of files) {
    const file = path.join(dir, rel);
    const before = fs.readFileSync(file).toString("latin1");
    const after = [run.copy, visiblePath(run.copy)].reduce(
      (now, at) => now.replaceAll(bytes(at), bytes(visiblePath(run.workspace))),
      before,
    );
    if (after !== before) fs.writeFileSync(file, Buffer.from(after, "latin1"));
  }
}

// ---------------------------------------------------------------- what somebody left there

const strayDir = (run) => path.join(runDir(run), "strays");
/** Whoever does the task may write there all the same, although he is told to leave it alone. */
const WRITES = new Set(["work", "optimize", "mend"]);

/** The files in the copy that were not there at the start, or not like that. */
function strays(run) {
  const known = run.copy && readJson(manifestFile(run));
  if (!known) return [];
  const now = listed(run.copy)?.files ?? [];
  return now
    .filter(({ rel, stat }) => {
      const [size, at] = known.files[rel] ?? [];
      return size !== stat.size || at !== Math.round(stat.mtimeMs);
    })
    .map(({ rel }) => rel);
}

/**
 * Puts aside what somebody left in the copy, as long as nobody is at work who may still need it.
 * It is kept, for whoever has read it before must not have (`strayFiles`).
 */
export function tidy(run) {
  if (!run.copy || run.jobs.some((j) => j.state === "started" && WRITES.has(j.kind))) return;
  for (const rel of strays(run)) {
    const [file, kept] = [path.join(run.copy, rel), path.join(strayDir(run), randomId(), rel)];
    fs.mkdirSync(path.dirname(kept), { recursive: true });
    fs.cpSync(file, kept);
    fs.rmSync(file, { force: true });
    const original = path.join(run.workspace, rel);
    const known = readJson(manifestFile(run)).files[rel];
    const stat = known && fs.statSync(original, { throwIfNoEntry: false });
    // The user may have gone on working on his own meanwhile.
    if (stat && stamp(stat).every((x, i) => x === known[i])) copyFile(original, file, stat);
  }
}

/** Every file somebody has left there so far, `{ file, at, name }`; what he wrote himself, he may have read. */
export function strayFiles(run) {
  const kept = strayDir(run);
  const old = fs.existsSync(kept)
    ? fs
        .readdirSync(kept, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name))
        // Each lies in a folder of its own.
        .map((file) => ({
          file,
          at: run.copy,
          name: path.relative(kept, file).split(path.sep).slice(1).join(path.sep),
        }))
    : [];
  return [
    ...old,
    ...strays(run).map((name) => ({ file: path.join(run.copy, name), at: run.copy, name })),
  ];
}
