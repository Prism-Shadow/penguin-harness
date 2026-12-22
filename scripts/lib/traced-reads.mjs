/**
 * What a generator asked the file system, and whether it would get the same answers now.
 *
 * A generator that reads its inputs through `node:fs` and nothing else writes the same outputs as
 * long as every answer it got is the same: what each file held, what each directory listed, which
 * paths were a file, a directory or nothing, where each link led. `traceReads` records those
 * answers while it runs, with the modules it was loaded from; `changedAnswer` asks again. A failed
 * lookup is an answer too, so a file that appears where a program would have looked first counts.
 * Nothing is compared by date, and the generator's own outputs are recorded as it left them. Every
 * path is taken from the repository's root, so a record holds in a copy of the tree as well.
 *
 * Third-party packages are not asked about one file at a time: what is installed is what
 * `node_modules/.pnpm/lock.yaml` says, and that file is one of the answers.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The functions as Node has them: a check must never go through a trace. */
const real = { ...fs };
const native = fs.realpathSync.native;

export const INSTALLED = "node_modules/.pnpm/lock.yaml";
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 32);
const posix = (p) => p.split(path.sep).join("/");

function listing(dir, counts) {
  const entries = real.readdirSync(dir, { withFileTypes: true }).filter((e) => counts(e.name));
  const kind = (e) => (e.isDirectory() ? "dir" : e.isFile() ? "file" : "other");
  return sha256(JSON.stringify(entries.map((e) => [e.name, kind(e)]).sort()));
}

const ANSWERS = {
  files(file) {
    try {
      return sha256(real.readFileSync(file));
    } catch {
      return null;
    }
  },
  kinds(file) {
    const stat = real.statSync(file, { throwIfNoEntry: false, bigint: false });
    return stat === undefined
      ? null
      : stat.isDirectory()
        ? "dir"
        : stat.isFile()
          ? "file"
          : "other";
  },
  lists: (dir) => listing(dir, () => true),
  /** What a search that leaves every `dist` out sees: a package built since is no change to it. */
  sources: (dir) => listing(dir, (name) => name !== "dist"),
  links(file, root) {
    try {
      return posix(path.relative(real.realpathSync(root), real.realpathSync(file)));
    } catch {
      return null;
    }
  },
};

/** An answer that asking throws for is none, whatever it threw. */
function ask(question, file, root) {
  try {
    return ANSWERS[question](file, root);
  } catch {
    return null;
  }
}

/** The system's temporary directory, by every path: the TypeScript loader keeps its output there. */
const TEMP = [os.tmpdir(), real.realpathSync(os.tmpdir())].map((dir) => dir + path.sep);

/** Whether pnpm put `file` there from its lockfile: a package that is none of the workspace's. */
function installed(file, workspace) {
  const at = posix(file);
  const last = at.lastIndexOf("/node_modules");
  if (last === -1) return false;
  const inside = /^\/((?:@[^/]+\/)?[^/]+)/.exec(at.slice(last + 13));
  return inside === null || (!workspace.has(inside[1]) && !inside[1].startsWith(".cache"));
}

/**
 * Records every answer from now on, and every module loaded from now on. `workspace` holds the names
 * of this repository's packages, whose files are asked about even under a `node_modules`. `finish()`
 * stops and returns `{ answers }`, the record `{ files, kinds, lists, sources, links }`, each a path
 * relative to `root` → the answer. Or `{ why }` when something was read in a way this module does not follow,
 * or read differently twice.
 */
export function traceReads(root, workspace) {
  const record = { files: {}, kinds: {}, lists: {}, sources: {}, links: {} };
  const written = new Set();
  let why = null;
  let on = true;
  // Node's own functions call each other by way of `fs`: only the outermost call is the reader's.
  let inside = false;
  const alone = (run) => {
    inside = true;
    try {
      return run();
    } finally {
      inside = false;
    }
  };
  const located = (arg) => {
    if (arg instanceof URL) return fileURLToPath(arg);
    return typeof arg === "string" ? path.resolve(arg) : null;
  };
  const note = (question, arg, answer) => {
    const file = located(arg);
    if (file === null || installed(file, workspace)) return;
    if (
      !file.startsWith(root + path.sep) &&
      TEMP.some((dir) => (file + path.sep).startsWith(dir))
    ) {
      return;
    }
    const rel = posix(path.relative(root, file)) || ".";
    const now = answer === undefined ? ask(question, file, root) : answer;
    if (rel in record[question] && record[question][rel] !== now && !written.has(file)) {
      why ??= `${rel} changed while it was read`;
    }
    record[question][rel] = now;
  };
  const wrapped = [];
  /** Puts `before` ahead of `fs[name]`, or `after`, which is given the result, behind it. */
  const wrap = (name, before, after = () => {}) => {
    const original = real[name];
    wrapped.push(name);
    fs[name] = Object.assign((...args) => {
      if (!on || inside) return original(...args);
      return alone(() => {
        before(...args);
        const result = original(...args);
        after(result, ...args);
        return result;
      });
    }, original);
  };
  // The bytes themselves where the reader took bytes, so that they are read and hashed once.
  wrap(
    "readFileSync",
    (file) => {
      if (!real.existsSync(located(file) ?? "")) note("files", file, null);
    },
    (bytes, file) => note("files", file, Buffer.isBuffer(bytes) ? sha256(bytes) : undefined),
  );
  for (const name of ["statSync", "lstatSync", "existsSync", "accessSync"]) {
    wrap(name, (file) => note("kinds", file));
  }
  const anyList = (dir) => note("lists", dir);
  let listed = anyList;
  wrap("readdirSync", (dir) => listed(dir));
  wrap("realpathSync", (file) => note("links", file));
  fs.realpathSync.native = (file, ...rest) =>
    alone(() => {
      note("links", file);
      return native(file, ...rest);
    });
  for (const name of ["writeFileSync", "mkdirSync", "rmSync", "unlinkSync", "rmdirSync"]) {
    wrap(name, (file) => written.add(located(file)));
  }
  // Ways in and out that are not followed: a generator that starts to use one is always run.
  for (const name of [
    ...["appendFileSync", "copyFileSync", "cpSync", "createReadStream", "createWriteStream"],
    ...["open", "openSync", "opendir", "opendirSync", "readFile", "readdir", "renameSync"],
    ...["readlinkSync", "stat", "lstat", "symlinkSync", "writeFile"],
  ]) {
    wrap(name, () => {
      why ??= `it used fs.${name}`;
    });
  }
  syncBuiltinESMExports();
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const found = next(specifier, context);
      const url = found.url.replace(/[?#].*$/, "");
      if (url.startsWith("file:")) alone(() => note("files", new URL(url)));
      return found;
    },
  });

  return {
    /**
     * Records of a listing the compiler `ts` makes in its search for a project's sources only what
     * the search can take from it: in the project's directory the names its includes begin with,
     * if none is a pattern, and no `dist` when it excludes every one. Whatever else a build makes
     * there is no change.
     */
    follow({ sys }) {
      const search = sys.readDirectory;
      sys.readDirectory = (dir, extensions, excludes, includes, ...rest) => {
        const at = path.resolve(dir);
        const names = (includes?.length ? includes : ["*"]).map(
          (include) => path.relative(at, path.resolve(at, include)).split(path.sep)[0],
        );
        const named = !names.some((name) => name === "" || /[*?]/.test(name));
        const question = excludes?.includes("**/dist") ? "sources" : "lists";
        listed = (asked) => {
          if (!named || located(asked) !== at) return note(question, asked);
          for (const name of names) if (name !== "..") note("kinds", path.join(at, name));
        };
        try {
          return search.call(sys, dir, extensions, excludes, includes, ...rest);
        } finally {
          listed = anyList;
        }
      };
    },
    /** Records the answer for a file this module could not see being read. */
    read: (file) => alone(() => note("files", file)),
    finish() {
      on = false;
      hooks.deregister();
      for (const name of wrapped) fs[name] = real[name];
      fs.realpathSync.native = native;
      syncBuiltinESMExports();
      if (why !== null) return { why };
      // What it wrote, and the directories it wrote in, as they are now.
      for (const file of written) {
        const rel = posix(path.relative(root, file));
        if (ask("kinds", file) === "file") record.files[rel] = ask("files", file);
        for (const question of Object.keys(record)) {
          for (const known of Object.keys(record[question])) {
            const parent = known === "." ? "" : `${known}/`;
            if (known === rel || `${rel}/`.startsWith(parent)) {
              record[question][known] = ask(question, path.join(root, known), root);
            }
          }
        }
      }
      record.files[INSTALLED] = ask("files", path.join(root, INSTALLED));
      return { answers: record };
    },
  };
}

/** What `record.files` and `record.lists` hold for a path read by other means. */
export const fileAnswer = (file) => ask("files", file);
export const directoryAnswer = (dir) => ask("lists", dir);

/** The first path of `record` that would be answered differently now, or null when none would. */
export function changedAnswer(root, record) {
  for (const question of Object.keys(ANSWERS)) {
    for (const [rel, answer] of Object.entries(record[question])) {
      if (ask(question, path.resolve(root, rel), root) !== answer) return rel;
    }
  }
  return null;
}
