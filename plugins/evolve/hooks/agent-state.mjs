// The Agent this run belongs to: who holds it, which version it is, and the only code that writes
// into it — an accepted lesson goes in, an undone one comes out. Everything here is limited to
// Skills this mode wrote and to a paragraph at the end of AGENTS.md.
//
// A finished run leaves `<agent>/snapshots/evolve-<run>.json`: its outcome and report, and for an
// accepted one the changed files before and after. That record is also the write-ahead log: it is
// on disk, `state: "applying"`, before the first file changes, so a crash halfway is put back by
// `recover` at the next start.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  hashTree,
  listFiles,
  randomId,
  readJson,
  readText,
  sha256,
  writeJson,
  writeText,
} from "./files.mjs";

const LOCK_FILE = "evolve.lock";
/** A run that has shown no sign of life for this long no longer holds its Agent. */
export const ABANDONED_AFTER_MS = 2 * 60 * 60 * 1000;

export const stateDir = (agentDir) => path.join(agentDir, "agent_state");
const configFile = (agentDir) => path.join(stateDir(agentDir), "system_config.yaml");
const snapshotsDir = (agentDir) => path.join(agentDir, "snapshots");
const recordFile = (agentDir, run) => path.join(snapshotsDir(agentDir), `evolve-${run}.json`);

// ---------------------------------------------------------------- version

const VERSION_LINE = /^version:[ \t]*(\d+)/m;

/** The Agent State's version; a config without one is version 1. */
export function versionOf(agentDir) {
  const match = VERSION_LINE.exec(readText(configFile(agentDir)) ?? "");
  return match ? Number(match[1]) : 1;
}

function withVersion(config, version) {
  return VERSION_LINE.test(config)
    ? config.replace(VERSION_LINE, `version: ${version}`)
    : `version: ${version}\n${config}`;
}

/** Why the Agent State cannot be written, or null. Every place an accepted lesson touches is tried. */
export function unwritable(agentDir) {
  if (readText(configFile(agentDir)) === null) return "its system_config.yaml cannot be read";
  for (const dir of [
    stateDir(agentDir),
    path.join(stateDir(agentDir), "skills"),
    snapshotsDir(agentDir),
  ]) {
    const probe = path.join(dir, `.penguin-tmp-${randomId()}`);
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(probe, "");
      fs.rmSync(probe);
    } catch (err) {
      return `${dir} cannot be written (${err.code ?? err.message})`;
    }
  }
  const tar = spawnSync("tar", ["--version"]);
  return tar.status === 0 ? null : "the `tar` command needed for a snapshot is missing";
}

// ---------------------------------------------------------------- one run at a time

/**
 * Takes the Agent for one run: null when it is ours now, otherwise the run that holds it.
 * `lastSign(holder)` is when the holding run last showed a sign of life, 0 when it is over.
 */
export function takeAgent(agentDir, holder, lastSign, now = Date.now()) {
  const file = path.join(agentDir, LOCK_FILE);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      fs.writeFileSync(file, `${JSON.stringify(holder)}\n`, { flag: "wx" });
      return null;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
    const other = readJson(file);
    if (other?.run === holder.run) return null;
    if (other && now - lastSign(other) < ABANDONED_AFTER_MS) return other;
    // Over, abandoned or unreadable. Renaming first lets only one of two takers clear it.
    const aside = `${file}.${randomId()}`;
    try {
      fs.renameSync(file, aside);
      fs.rmSync(aside, { force: true });
    } catch {
      // Another taker was faster; look again.
    }
  }
  return readJson(file) ?? { run: "unknown" };
}

/** Gives the Agent back, if this run still holds it. */
export function releaseAgent(agentDir, run) {
  const file = path.join(agentDir, LOCK_FILE);
  if (readJson(file)?.run === run) fs.rmSync(file, { force: true });
}

export const holdsAgent = (agentDir, run) => readJson(path.join(agentDir, LOCK_FILE))?.run === run;

// ---------------------------------------------------------------- records of finished runs

export const readRecord = (agentDir, run) => readJson(recordFile(agentDir, run)) ?? null;
export const writeRecord = (agentDir, record) =>
  writeJson(recordFile(agentDir, record.run), record);

/** The records beside the snapshots, oldest first. */
export function records(agentDir) {
  return listFiles(snapshotsDir(agentDir))
    .filter((name) => /^evolve-\d{8}-[\w-]+\.json$/.test(name))
    .map((name) => readJson(path.join(snapshotsDir(agentDir), name)))
    .filter((record) => record && typeof record.run === "string")
    .sort((a, b) => String(a.finished_at).localeCompare(String(b.finished_at)));
}

const accepted = (agentDir) => records(agentDir).filter((r) => r.state === "applied");

/** The latest accepted run that wrote the Skill `name`: a run that changes it again must still pass its exam. */
export const lastRunOfSkill = (agentDir, name) =>
  accepted(agentDir).findLast((r) => r.lesson?.kind === "skill" && r.lesson.name === name) ?? null;

export const isOwnSkill = (agentDir, name) => lastRunOfSkill(agentDir, name) !== null;

const skillDir = (agentDir, name) => path.join(stateDir(agentDir), "skills", name);
/** One hash for a Skill as it lies there, null when there is none; that of its page where that is all. */
export function skillHash(agentDir, name) {
  const dir = skillDir(agentDir, name);
  const page = readText(path.join(dir, "SKILL.md"));
  const files = listFiles(dir);
  if (files.length === 0) return null;
  return page !== null && files.length === 1 ? sha256(page) : hashTree(dir);
}

// ---------------------------------------------------------------- edits nobody tested

/** A hash per file of the Skills and AGENTS.md: what a version is made of, as far as this mode goes. */
export function contentHashes(agentDir) {
  const state = stateDir(agentDir);
  const files = ["AGENTS.md", ...listFiles(path.join(state, "skills")).map((f) => `skills/${f}`)];
  const hashes = {};
  for (const rel of files) {
    const full = path.join(state, rel);
    if (/\.penguin-tmp/.test(rel) || !fs.existsSync(full) || !fs.lstatSync(full).isFile()) continue;
    hashes[rel] = sha256(fs.readFileSync(full));
  }
  return hashes;
}

/** How many files changed since the current version was accepted; null when that version was not accepted by a run. */
export function untestedEdits(agentDir) {
  const version = versionOf(agentDir);
  const record = accepted(agentDir).findLast((r) => r.agent?.to === version);
  if (!record?.content) return null;
  const now = contentHashes(agentDir);
  const names = new Set([...Object.keys(now), ...Object.keys(record.content)]);
  return [...names].filter((name) => now[name] !== record.content[name]).length;
}

// ---------------------------------------------------------------- snapshot

const LEFT_OUT = [
  "agent_state/.vault.toml",
  "agent_state/workbenches/*/.build",
  "agent_state/workbenches/*/node_modules",
  "*.penguin-tmp*",
];

function pack(agentDir, file) {
  const tmp = `${file}.tmp-${randomId()}`;
  const res = spawnSync(
    "tar",
    [
      "-czf",
      path.basename(tmp),
      "-C",
      "..",
      ...LEFT_OUT.map((p) => `--exclude=${p}`),
      "agent_state",
    ],
    { cwd: path.dirname(file), encoding: "utf8" },
  );
  // Status 1 of GNU tar: a file changed while it was read, and the archive is complete.
  if (res.status !== 0 && !(res.status === 1 && /file changed as we read it/.test(res.stderr))) {
    fs.rmSync(tmp, { force: true });
    throw new Error(
      `the snapshot failed: ${(res.stderr || String(res.error)).trim().slice(0, 300)}`,
    );
  }
  return tmp;
}

/** The files of a snapshot as one hash per path, read by unpacking it into a directory of its own. */
function hashesIn(archive) {
  const dir = fs.mkdtempSync(path.join(path.dirname(archive), ".evolve-tmp-"));
  try {
    const res = spawnSync("tar", ["-xzf", path.join("..", path.basename(archive))], { cwd: dir });
    if (res.status !== 0) return null;
    const hashes = {};
    for (const rel of listFiles(dir)) {
      const full = path.join(dir, rel);
      if (fs.lstatSync(full).isFile()) hashes[rel] = sha256(fs.readFileSync(full));
    }
    return JSON.stringify(hashes);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Packs the Agent State as `v<N>.tar.gz` and returns the file name. A file of that name is taken
 * at its word only when it holds exactly what is there now: it stays from when the version was
 * first packed, and the user may have edited the Agent since. Then a second archive is added.
 */
export function snapshot(agentDir, version, now = new Date()) {
  const dir = snapshotsDir(agentDir);
  fs.mkdirSync(dir, { recursive: true });
  const name = `v${version}.tar.gz`;
  const file = path.join(dir, name);
  const tmp = pack(agentDir, file);
  if (!fs.existsSync(file)) {
    fs.renameSync(tmp, file);
    return name;
  }
  if (hashesIn(tmp) === hashesIn(file)) {
    fs.rmSync(tmp, { force: true });
    return name;
  }
  const time = now.toISOString().replace(/[-:]|\.\d+/g, "");
  const backup = `evolve-backup-v${version}-${time}-${randomId()}.tar.gz`;
  fs.renameSync(tmp, path.join(dir, backup));
  return backup;
}

// ---------------------------------------------------------------- accept, undo, recover

/** The paragraph an AGENTS.md lesson becomes; the marks around it let undo find it again. */
const agentsBlock = (run, text) =>
  `\n<!-- self-evolution ${run} -->\n${text.trim()}\n<!-- /self-evolution ${run} -->\n`;

const put = (file, content) => {
  if (content === null) fs.rmSync(file, { force: true });
  else writeText(file, content);
};

/**
 * Makes the candidate the Agent's next version. `run.lesson` is `{ kind: "skill", name, files, base }`
 * (`base` = the hash of the Skill it was derived from, null for a new one; what its earlier example
 * had and the new one has not goes) or
 * `{ kind: "agents_md", text }`. Returns `{ from, to, snapshot }`, or `{ conflict }` and leaves
 * everything as it was when someone else changed the same place meanwhile.
 */
export function accept(agentDir, { run, version, lesson, record }) {
  const state = stateDir(agentDir);
  const current = versionOf(agentDir);
  if (current !== version)
    return { conflict: `version ${version} became ${current} during the run` };
  const at = (rel) => readText(path.join(state, rel));
  let changed;
  if (lesson.kind === "skill") {
    const rel = `skills/${lesson.name}`;
    if (skillHash(agentDir, lesson.name) !== (lesson.base ?? null))
      return { conflict: `${rel} was changed during the run` };
    const fresh = lesson.files.map((f) => ({ path: `${rel}/${f.path}`, after: f.text }));
    const gone = listFiles(path.join(state, rel, "example"))
      .map((file) => `${rel}/example/${file}`)
      .filter((file) => !fresh.some((f) => f.path === file))
      .map((file) => ({ path: file, after: null }));
    changed = [...fresh, ...gone].map((f) => ({ ...f, before: at(f.path) }));
  } else {
    const before = at("AGENTS.md");
    changed = [
      { path: "AGENTS.md", before, after: (before ?? "") + agentsBlock(run, lesson.text) },
    ];
  }
  const config = readText(configFile(agentDir));
  const archive = snapshot(agentDir, version);
  const files = [
    ...changed,
    { path: "system_config.yaml", before: config, after: withVersion(config, version + 1) },
  ];
  const applying = {
    ...record,
    run,
    state: "applying",
    agent: { from: version, to: version + 1 },
    snapshot: archive,
    files,
    finished_at: new Date().toISOString(),
  };
  writeRecord(agentDir, applying);
  try {
    for (const f of files) put(path.join(state, f.path), f.after);
  } catch (err) {
    restore(agentDir, applying);
    fs.rmSync(recordFile(agentDir, run), { force: true });
    throw err;
  }
  writeRecord(agentDir, { ...applying, state: "applied", content: contentHashes(agentDir) });
  return { from: version, to: version + 1, snapshot: archive };
}

/** Puts back every file of a record that still holds what the record wrote; returns the ones someone changed since. */
function restore(agentDir, record) {
  const kept = [];
  for (const f of [...record.files].reverse()) {
    const file = path.join(stateDir(agentDir), f.path);
    const now = readText(file);
    if (now === f.before) continue;
    if (now === f.after) {
      put(file, f.before);
      if (f.before === null)
        removeEmptyDirs(path.dirname(file), path.join(stateDir(agentDir), "skills"));
      continue;
    }
    if (f.path === "system_config.yaml" && now !== null) {
      // Settings the user saved since stay; only the number goes back.
      if (versionOf(agentDir) === record.agent.to) put(file, withVersion(now, record.agent.from));
      continue;
    }
    // AGENTS.md may have grown around the paragraph this run added: take out exactly that.
    const added = f.path === "AGENTS.md" ? f.after.slice((f.before ?? "").length) : "";
    if (added && now !== null && now.split(added).length === 2)
      put(
        file,
        now.replace(added, () => ""),
      );
    else kept.push(f.path);
  }
  return kept;
}

/** Removes the folder of a Skill's file and those around it, as long as nothing else lives there. */
function removeEmptyDirs(dir, skills) {
  try {
    for (let at = dir; path.dirname(at).startsWith(skills); at = path.dirname(at)) fs.rmdirSync(at);
  } catch {
    // Not empty.
  }
}

/** Finishes what a crash left half done: every record still `applying` is taken back. */
export function recover(agentDir) {
  for (const record of records(agentDir).filter((r) => r.state === "applying")) {
    restore(agentDir, record);
    fs.rmSync(recordFile(agentDir, record.run), { force: true });
  }
}

/** The accepted run that made the version in use, or null: the only one that can be taken back. */
export const upgradeInUse = (agentDir) => {
  const version = versionOf(agentDir);
  return accepted(agentDir).findLast((r) => r.agent.to === version) ?? null;
};

/** Why the upgrade of `run` cannot be taken back, or null. */
function notUndoable(agentDir, run, record) {
  if (!record?.files) return `this Agent has no upgrade from the run ${run}`;
  const { from, to } = record.agent;
  if (record.state === "undone")
    return `that upgrade, from version ${from} to ${to}, was already taken back on ${record.undone_at.slice(0, 10)}`;
  const version = versionOf(agentDir);
  if (version > to)
    return `the Agent has moved on from version ${to} to version ${version} since, and going back to version ${from} would throw away the later work`;
  // Numbers come back after an undo, so the same number is not yet the same version.
  if (upgradeInUse(agentDir)?.run !== run)
    return `the version ${to} that upgrade made is no longer in use; the Agent is at version ${version} from elsewhere`;
  return null;
}

/**
 * Takes back the upgrade the run `run` made. `{ from, to, kept }` names the files left alone
 * because someone edited them since; `{ refused }` says why nothing was done.
 */
export function undo(agentDir, run) {
  const record = records(agentDir).find((r) => r.run === run);
  const refused = notUndoable(agentDir, run, record);
  if (refused) return { refused };
  const kept = restore(agentDir, record);
  writeRecord(agentDir, {
    ...record,
    state: "undone",
    undone_at: new Date().toISOString(),
    ...(kept.length > 0 ? { undo_kept: kept } : {}),
  });
  return {
    run: record.run,
    from: record.agent.to,
    to: record.agent.from,
    lesson: record.lesson,
    kept,
  };
}
