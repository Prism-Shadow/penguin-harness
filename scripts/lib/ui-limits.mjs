/**
 * Who raised a number of the UI limits, or put an entry into the baseline of the UI rules (the JSON
 * files in library/ui-rules), and whether anybody agreed.
 *
 * The check compares what it counts with those files, so whoever raises a number there has passed
 * the check. Therefore a higher number, or a new entry, stands only with a line `Limits: <reason>`
 * in the message of the commit that raises it, or of a later one that agrees to it. The check
 * prints each with that line, for whoever keeps the limits to see.
 *
 * A limit above what is there is room for new work by hand that nobody sees. `loose` names it.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Where a branch may have begun. The long-running branch of the rewrite goes when it is merged. */
const LINES = ["ui-rewrite", "origin/ui-rewrite", "main", "origin/main", "upstream/main"];

const gitIn =
  (root) =>
  (args, input = "") =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      input,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["pipe", "pipe", "ignore"],
    }).trim();
const orNothing = (run) => {
  try {
    return run();
  } catch {
    return "";
  }
};

/**
 * The commit where this branch left the line it was made from: the nearest one of `lines` that it
 * has in common with HEAD. Undefined in a checkout without that history.
 */
export function whereItBegan(root, lines = LINES) {
  const git = gitIn(root);
  return lines
    .map((line) => ({ line, commit: orNothing(() => git(["merge-base", "HEAD", line])) }))
    .filter(({ commit }) => commit !== "")
    .map((at) => ({ ...at, ahead: Number(git(["rev-list", "--count", `${at.commit}..HEAD`])) }))
    .sort((a, b) => a.ahead - b.ahead)[0];
}

/** `{ a: { b: 1 }, c: ["x", "x"] }` as `{ "a b": 1, "c x": 2 }`: a list counts its lines. */
function flat(value, name = "", into = {}) {
  if (typeof value === "number") into[name] = value;
  else if (Array.isArray(value))
    for (const line of value) into[`${name} ${line}`] = (into[`${name} ${line}`] ?? 0) + 1;
  else for (const [key, of] of Object.entries(value)) flat(of, name ? `${name} ${key}` : key, into);
  return into;
}

/** The limits that are higher than what was counted: `{ name, limit, n }`. */
export function loose(limits, counts) {
  const found = flat(counts);
  return Object.entries(flat(limits))
    .map(([name, limit]) => ({ name, limit, n: found[name] ?? 0 }))
    .filter(({ limit, n }) => limit > n);
}

/** This file: nobody had to give a reason before it was there. */
const THIS = "scripts/lib/ui-limits.mjs";

/**
 * The numbers of `file` that were raised since this branch and main parted and are in force, a new
 * entry of a list included:
 * `{ name, from, to, commit, reason }`, without a `reason` where nobody agreed, without a `commit`
 * where the change is not committed. Undefined where the history is missing, as in a shallow clone.
 */
export function raised(
  root,
  file,
  { mains = ["origin/main", "upstream/main", "main"], rule = THIS } = {},
) {
  const git = gitIn(root);
  const base = whereItBegan(root, mains)?.commit;
  if (base === undefined) return undefined;
  const now = flat(JSON.parse(readFileSync(join(root, file), "utf8")));

  const has = (commit, path) =>
    orNothing(() => git(["cat-file", "-e", `${commit}:${path}`]) || "yes") === "yes";
  // Where main does not have this check yet, from the commit that brought it on: work of a branch
  // that is older than that commit, and joined it later, counts as well.
  const begins = has(base, rule)
    ? base
    : git(["log", "--diff-filter=A", "--format=%H", `${base}..HEAD`, "--", rule])
        .split("\n")
        .at(-1);
  if (begins === "") return [];

  const commits = git(["log", "--full-history", "--format=%H %P", `${begins}..HEAD`, "--", file])
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split(" "));
  const states = statesOf(git, file, new Set(["HEAD", ...commits.flat()]));
  const rises = [
    { now, before: [states.get("HEAD")] },
    ...commits.map(([commit, ...parents]) => ({
      commit,
      now: states.get(commit),
      before: parents.map((p) => states.get(p)),
    })),
  ];

  const agreed = git(["log", "--grep=^Limits: ", "--format=%H%x00%B%x01", `${begins}..HEAD`])
    .split("\x01")
    .map((one) => one.trim().split("\0"))
    .filter(([, message]) => message !== undefined)
    .map(([commit, message]) => ({ commit, reason: reasonOf(message) }));
  const isBefore = (a, b) =>
    a === b || orNothing(() => git(["merge-base", "--is-ancestor", a, b]) || "yes") === "yes";

  const found = new Map();
  for (const { commit, now: then, before } of rises)
    for (const [name, to] of Object.entries(then)) {
      // A merge raises only what is higher than on both of its sides.
      const from = Math.max(...before.map((state) => state[name] ?? 0));
      // Lowered again since: that rise is over.
      if (to <= from || (now[name] ?? 0) <= from) continue;
      const reason = commit && agreed.find((by) => isBefore(commit, by.commit))?.reason;
      // The oldest without a reason says most about where to look.
      if (!found.has(name) || reason === undefined || found.get(name).reason !== undefined)
        found.set(name, {
          name,
          from,
          to: now[name],
          ...(commit && { commit }),
          ...(reason && { reason }),
        });
    }
  return [...found.values()];
}

/** The line as written, over as many lines as the message was wrapped to. */
const reasonOf = (message) =>
  /^Limits: ([^]*?)(?=\n\s*\n|\n[A-Z][\w-]*: |$(?![^]))/m.exec(message)[1].replace(/\s+/g, " ");

/** What `file` said in each of these commits; nothing where it was not there. */
function statesOf(git, file, commits) {
  const list = [...commits];
  const out = git(
    ["cat-file", "--batch=%(objecttype)"],
    list.map((commit) => `${commit}:${file}\n`).join(""),
  );
  // One JSON object to a commit, after its line "blob", or a line that says it is missing.
  const parts = out.split(/^(?=blob$|\S+ missing$)/m);
  return new Map(
    list.map((commit, i) => [
      commit,
      parts[i].startsWith("blob") ? flat(JSON.parse(parts[i].slice(parts[i].indexOf("\n")))) : {},
    ]),
  );
}
