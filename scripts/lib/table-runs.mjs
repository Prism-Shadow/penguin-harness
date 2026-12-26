/**
 * The runs of the table and docs generator (scripts/penguin-kit.mjs), kept so that a table which
 * is still what a run would write is not generated again.
 *
 * One build of the app asks for the same tables several times: each package's own build writes its
 * table, the install image wants every one of them current, and so do the tests and the typecheck.
 * A run loads whole programs into the compiler, by far the longest part of those builds. So each
 * run leaves a record of everything it read and wrote (traced-reads.mjs), and the next run with the
 * same arguments first asks whether any of it changed. Only if nothing did, the outputs on disk are
 * taken as they are. Nobody has to say that a table was made before.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { changedAnswer, traceReads } from "./traced-reads.mjs";
import { workspacePackages } from "./workspace-types.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
/** Bump when a record's shape or meaning changes. */
const FORMAT = 1;
const posix = (p) => p.split(path.sep).join("/");
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
/** A path as one file name, a directory's own a prefix of those under it. */
const flat = (rel) => rel.replaceAll("/", "+");
const recordsDir = (root) => path.join(root, "node_modules", ".cache", "penguin-tables");

/**
 * What a run takes from the workspace's manifests: each package's place and the declarations it
 * exports. Not the manifests themselves, or a version anywhere would be a change to every table.
 */
function workspaceHash(packages, root) {
  const taken = [...packages].map(([name, pkg]) => [name, path.relative(root, pkg.dir), pkg.types]);
  return sha256(JSON.stringify(taken));
}

/** The arguments with every path from `root`, so that a run counts from whichever directory. */
function fromRoot(argv, cwd, root) {
  return argv.map((arg, i) =>
    i === 0 || arg.startsWith("-") ? arg : posix(path.relative(root, path.resolve(cwd, arg))),
  );
}

/**
 * Runs `generate({ packages, trace })`, with the workspace's packages, for the command line `argv`
 * unless its last run's outputs are current. A run that only checks or fails is never recorded;
 * what a recorded one said on stderr is said again.
 */
export async function tableRun({ argv, cwd = process.cwd(), root = ROOT, generate }) {
  const packages = workspacePackages(root);
  const records = ["build", "docs"].includes(argv[0]) && argv.includes("--out");
  if (!records || argv.some((arg) => ["--check", "--help", "-h"].includes(arg))) {
    return generate({ packages, trace: { read() {}, follow() {} } });
  }
  const args = fromRoot(argv, cwd, root);
  const workspace = workspaceHash(packages, root);
  const out = args[args.indexOf("--out") + 1];
  const name = `${flat(out)}+${sha256(JSON.stringify(args)).slice(0, 16)}.json`;
  const file = path.join(recordsDir(root), name);
  let last = null;
  try {
    last = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    // The first run, or a record cut short.
  }
  const say = (text) => console.log(`penguin-kit ${argv[0]}: ${out} ${text}`);
  if (last?.format === FORMAT) {
    const changed = last.workspace === workspace ? changedAnswer(root, last) : "the workspace";
    if (changed === null) {
      process.stderr.write(last.stderr);
      return say("kept, nothing it was made from has changed");
    }
    say(`is made again, ${changed} changed`);
  }
  fs.rmSync(file, { force: true });
  let stderr = "";
  const write = process.stderr.write;
  process.stderr.write = function (chunk, ...rest) {
    stderr += chunk;
    return write.call(process.stderr, chunk, ...rest);
  };
  const trace = traceReads(root, new Set(packages.keys()));
  let read;
  try {
    await generate({ packages, trace });
  } finally {
    read = trace.finish();
    process.stderr.write = write;
  }
  if ((process.exitCode ?? 0) !== 0) return;
  if (read.why) return say(`will be made again next time: ${read.why}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const part = `${file}.${process.pid}`;
  fs.writeFileSync(
    part,
    JSON.stringify({ format: FORMAT, out, workspace, stderr, ...read.answers }),
  );
  fs.renameSync(part, file);
}

/** The runs that wrote into `dir` and would write the same now: their records, `out` from `root`. */
export function currentRuns(dir, root = ROOT) {
  const records = recordsDir(root);
  if (!fs.existsSync(records)) return [];
  const workspace = workspaceHash(workspacePackages(root), root);
  return fs
    .readdirSync(records)
    .filter((f) => f.startsWith(`${flat(posix(path.relative(root, dir)))}+`) && f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(records, f), "utf8")))
    .filter((r) => r.format === FORMAT && r.workspace === workspace)
    .filter((r) => changedAnswer(root, r) === null);
}

/**
 * Whether the tables and docs of the plugin in `dir`, every `--out` its build line names, are what
 * that build would write now. False for a build line that names none.
 */
export function pluginTablesCurrent(dir, root = ROOT) {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const outs = [...(scripts?.build ?? "").matchAll(/ --out (\S+)/g)].map(([, out]) =>
    posix(path.relative(root, path.join(dir, out))),
  );
  if (outs.length === 0) return false;
  const runs = currentRuns(dir, root);
  return outs.every((out) => runs.some((run) => run.out === out));
}
