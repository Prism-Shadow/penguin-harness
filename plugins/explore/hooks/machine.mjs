// Which files of this machine the local look may open, and where the user's projects are. The
// rules are here and not only in what the background agent is told: it names a path, and this
// decides. Everything is read, nothing written.
//
// - Only below the home folder of the account this runs under, and only files that account owns,
//   both after links are resolved.
// - Of Claude Code and Codex: the conversations, the notes they keep and the instructions the user
//   gave them. Not their sign-ins, settings, pasted text or anything else there.
// - Of the rest: text and source files in a project. No hidden file or folder, none whose name
//   says it holds keys or the like, no data of the system or an application, nothing of this
//   harness, and not the Workspace, which the working Agent has in front of it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_BYTES = 512 * 1024;
/** How far below the home folder a project is looked for, and in how many folders. */
const DEPTH = 5;
const MAX_FOLDERS = 6000;

const PROJECT_SIGNS = new Set(
  ".git package.json pyproject.toml setup.py requirements.txt Cargo.toml go.mod pom.xml build.gradle build.gradle.kts composer.json Gemfile CMakeLists.txt Makefile README.md README AGENTS.md CLAUDE.md".split(
    " ",
  ),
);
/** Folders that hold what was installed or built. */
const BUILT = new Set(
  "node_modules bower_components dist build out target vendor venv env site-packages __pycache__ coverage deriveddata pods".split(
    " ",
  ),
);
/** Folders right below the home that belong to the system or to an application. */
const SYSTEM = new Set(
  "library appdata applications snap go miniconda3 anaconda3 pictures music movies videos public mail maildir thunderbird".split(
    " ",
  ),
);
/** On macOS opening one of these asks the user for a permission in this app's name. */
const ASKED_FOR = process.platform === "darwin" ? ["Desktop", "Documents", "Downloads"] : [];

const SOURCE =
  /\.(?:[cm]?[jt]sx?|py|go|rs|java|kts?|swift|[ch]|cc|cpp|hpp|cs|rb|php|lua|r|jl|scala|ex|exs|sh|sql|html|s?css|less|vue|svelte|graphql|proto)$/i;
const TEXT =
  /\.(?:mdx?|txt|rst|org|adoc|tex|json|jsonc|ya?ml|toml|gradle)$|^(?:readme|license|makefile|dockerfile|justfile)$/i;
const LOCKFILE = /^(?:package-lock|npm-shrinkwrap)\.json$|^pnpm-lock\.yaml$|lock$/i;
const SECRET_NAME =
  /(?:^|[._ -])(?:env|secrets?|credentials?|creds?|passwords?|passwd|passphrase|wallet|keystore|keychain|vault|cookies?|id[_-](?:rsa|dsa|ecdsa|ed25519)|kubeconfig|htpasswd|netrc|service[_-]?accounts?)(?:[._ -]|$)|密码|口令|密钥/i;
/** In code these name what handles a key; anywhere else they name the key. */
const SECRET_DATA =
  /(?:^|[._ -])(?:auth|tokens?|keys?|api[_-]?keys?|private|recovery|backup[_-]?codes?|mnemonic|seed)(?:[._ -]|$)/i;

const CLAUDE_FILES =
  /^(?:CLAUDE\.md|rules\/.+\.md|projects\/[^/]+\/(?:[^/]+\.jsonl|memory\/[^/]+\.md))$/;
const CODEX_FILES =
  /^(?:AGENTS(?:\.override)?\.md|(?:sessions\/.+|archived_sessions)\/rollout-[^/]+\.jsonl(?:\.zst)?)$/;

/** The path of `file` from `dir` with forward slashes, or null when it is not below it. */
function below(dir, file) {
  const rel = path.relative(dir, file);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join("/");
}
const real = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
};
const entries = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

/** This machine as the local look of one conversation sees it. */
export class Machine {
  constructor({ workspace, dataRoot }) {
    this.home = real(os.homedir());
    this.uid = process.getuid?.();
    if (this.home === null || !this.owned(this.home)) {
      throw new Error("the home folder of this account is not there or not its own");
    }
    this.claude = this.toolDir(process.env.CLAUDE_CONFIG_DIR, ".claude");
    this.codex = this.toolDir(process.env.CODEX_HOME, ".codex");
    this.workspace = workspace ? real(workspace) : null;
    this.dataRoot = real(dataRoot);
    const top = this.workspace && below(this.home, this.workspace)?.split("/")[0];
    this.closed = ASKED_FOR.filter((name) => name !== top);
  }

  owned(file) {
    return this.uid === undefined || fs.statSync(file).uid === this.uid;
  }

  toolDir(set, name) {
    const dir = set ? real(set) : null;
    return dir !== null && below(this.home, dir) ? dir : real(path.join(this.home, name));
  }

  /** A path as the background agent and the note write it. */
  shown(file) {
    return `~/${below(this.home, file)}`;
  }

  /** Why a folder below the home is not looked into, or null. */
  closedDir(dir) {
    const parts = below(this.home, dir)?.split("/");
    if (!parts) return "it is outside the home folder of this account";
    if (parts.some((part) => part.startsWith("."))) return "it is hidden";
    if (this.closed.includes(parts[0])) return `the system keeps ${parts[0]} closed`;
    if (SYSTEM.has(parts[0].toLowerCase()) || parts.some((part) => BUILT.has(part.toLowerCase())))
      return "it is no project of the user";
    if (parts.some((part) => SECRET_NAME.test(part))) return "its name says it holds secrets";
    if (this.dataRoot && (dir === this.dataRoot || below(this.dataRoot, dir)))
      return "it belongs to this harness";
    if (this.workspace && (dir === this.workspace || below(this.workspace, dir)))
      return "it is in the Workspace, which the working Agent has already";
    return null;
  }

  /**
   * The real path of a file that may be read, with what it is: "conversation", "notes" (what the
   * user or the tool wrote down for an agent) or "project". Throws with the reason otherwise.
   */
  open(given) {
    const typed = given.startsWith("~/") ? path.join(this.home, given.slice(2)) : given;
    const no = (why) => {
      throw new Error(`not read: ${why}`);
    };
    if (!path.isAbsolute(typed)) no("give the path as `places` or `find` shows it");
    const top = below(this.home, typed)?.split("/")[0];
    if (this.closed.includes(top)) no(`the system keeps ${top} closed`);
    const file = real(typed);
    // The same answer for both, so that nothing is learned of what lies elsewhere.
    if (file === null || !below(this.home, file)) no("there is no such file that may be read");
    const stat = fs.statSync(file);
    if (!stat.isFile()) no("it is not a file");
    if (!this.owned(file)) no("it belongs to another account");
    const at = new Date(stat.mtimeMs).toISOString();
    for (const [dir, files] of [
      [this.claude, CLAUDE_FILES],
      [this.codex, CODEX_FILES],
    ]) {
      const rel = dir && below(dir, file);
      if (!rel) continue;
      if (!files.test(rel)) no("only conversations, notes and instructions are read there");
      if (SECRET_NAME.test(path.basename(file))) no("its name says it holds secrets");
      return { file, at, kind: rel.endsWith(".md") ? "notes" : "conversation", bytes: stat.size };
    }
    const why = this.closedDir(path.dirname(file)) ?? this.closedFile(path.basename(file));
    if (why) no(why);
    if (stat.size > MAX_BYTES) no("it is too large");
    if (!this.projectOf(file)) no("it is in no project");
    return { file, at, kind: "project", bytes: stat.size };
  }

  closedFile(name) {
    if (name.startsWith(".")) return "it is hidden";
    if (SECRET_NAME.test(name) || (!SOURCE.test(name) && SECRET_DATA.test(name)))
      return "its name says it holds secrets";
    if (!SOURCE.test(name) && !TEXT.test(name)) return "it is not text or source code";
    return LOCKFILE.test(name) ? "it only lists what is installed" : null;
  }

  isProject(dir) {
    return entries(dir).some((entry) => PROJECT_SIGNS.has(entry.name));
  }

  projectOf(file) {
    for (let dir = path.dirname(file); below(this.home, dir); dir = path.dirname(dir)) {
      if (this.isProject(dir)) return dir;
    }
    return null;
  }

  /** The user's projects, `{ dir, at }`, the one worked on last first; `others` are folders a conversation was held in. */
  projects(others = []) {
    const found = new Map();
    const add = (dir) => {
      const times = [dir, path.join(dir, ".git", "index"), path.join(dir, ".git", "HEAD")].map(
        (p) => fs.statSync(p, { throwIfNoEntry: false })?.mtimeMs ?? 0,
      );
      found.set(dir, Math.max(...times));
    };
    let level = [this.home];
    let left = MAX_FOLDERS;
    for (let depth = 0; depth < DEPTH && level.length > 0 && left > 0; depth += 1) {
      const next = [];
      for (const parent of level) {
        for (const entry of entries(parent)) {
          const dir = path.join(parent, entry.name);
          if (!entry.isDirectory() || this.closedDir(dir) || (left -= 1) < 0) continue;
          if (this.isProject(dir)) add(dir);
          // A repository is one project; a folder with only a README may hold several.
          if (!fs.existsSync(path.join(dir, ".git"))) next.push(dir);
        }
      }
      level = next;
    }
    for (const other of new Set(others)) {
      const dir = real(other);
      if (dir && !found.has(dir) && !this.closedDir(dir) && this.isProject(dir)) add(dir);
    }
    return [...found]
      .map(([dir, ms]) => ({ dir, at: new Date(ms).toISOString() }))
      .sort((a, b) => b.at.localeCompare(a.at));
  }

  /** Every file of a project that may be read, as `open` would give it. */
  *filesOf(dir) {
    for (const entry of entries(dir)) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!this.closedDir(file)) yield* this.filesOf(file);
      } else if (entry.isFile() && !this.closedFile(entry.name)) {
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (!stat || stat.size > MAX_BYTES || (this.uid !== undefined && stat.uid !== this.uid))
          continue;
        yield { file, at: new Date(stat.mtimeMs).toISOString(), kind: "project", bytes: stat.size };
      }
    }
  }

  /** What the two tools keep, the newest first: conversations, and notes and instructions. */
  kept() {
    const list = (dir, files) =>
      dir === null
        ? []
        : this.under(dir, files === CLAUDE_FILES ? 3 : 5)
            .filter((file) => files.test(below(dir, file)))
            .flatMap((file) => {
              try {
                return [this.open(file)];
              } catch {
                return [];
              }
            });
    return [...list(this.claude, CLAUDE_FILES), ...list(this.codex, CODEX_FILES)].sort((a, b) =>
      b.at.localeCompare(a.at),
    );
  }

  under(dir, depth) {
    return entries(dir).flatMap((entry) => {
      const file = path.join(dir, entry.name);
      if (entry.isFile()) return [file];
      return entry.isDirectory() && depth > 1 ? this.under(file, depth - 1) : [];
    });
  }

  toolOf(file) {
    return this.codex && below(this.codex, file) ? "codex" : "claude";
  }
}
