import { posix, win32 } from "node:path";

const unresolved = "Recursive deletion has a target that cannot be verified before expansion.";
const outside = "Recursive deletion may affect the entire workspace or files outside it.";

/**
 * Split common shell commands into words without evaluating the text. Keep expansions
 * visible, even inside quotes. This is a lexical check, not a filesystem boundary.
 */
function* commands(text: string): Generator<string[]> {
  let words: string[] = [];
  let word: string | undefined;
  let quote = "";
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === undefined || (!quote && /[\s;&|()]/.test(c))) {
      if (word !== undefined) words.push(word);
      word = undefined;
      if (c === undefined || /[\r\n;&|()]/.test(c)) {
        if (words.length) yield words;
        words = [];
      }
    } else if (!quote && c === "#" && word === undefined) {
      while (i + 1 < text.length && text[i + 1] !== "\n") i++;
    } else if (c === quote) {
      quote = "";
    } else if (!quote && (c === "'" || c === '"')) {
      quote = c;
      word ??= "";
    } else {
      // Preserve Windows path separators while accepting escaped spaces and quotes.
      if (c === "\\" && quote !== "'" && /[\s'"]/.test(text[i + 1] ?? "")) i++;
      word = (word ?? "") + text[i];
    }
  }
}

const wrappers = /^(?:sudo|env|command|exec|nohup|doas|xargs|time|then|else|do|if|!)$/;
const shells = /^(?:sh|bash|dash|zsh|ksh|cmd|powershell|pwsh)$/;
const deletion = /^(?:rm|remove-item|ri|rd|rmdir|del|erase)$/;
const executable = (word: string) =>
  win32
    .basename(word)
    .toLowerCase()
    .replace(/\.exe$/, "");

function targets(name: string, args: string[]): string[] | undefined {
  let recursive = false;
  let flags = true;
  const paths: string[] = [];
  for (const arg of args) {
    if (flags && arg === "--") {
      flags = false;
    } else if (flags && arg.startsWith("-")) {
      if (/^(?:--recursive|-rec(?:urse)?|-[dfiIrvPR]*[rR][dfiIrvPR]*)$/i.test(arg))
        recursive = true;
    } else if (flags && name !== "rm" && /^(?:\/[sq])+$/i.test(arg)) {
      if (/\/s/i.test(arg)) recursive = true;
    } else {
      paths.push(arg);
    }
  }
  return recursive ? paths : undefined;
}

/** A find expression can remove a tree without invoking rm directly. */
function findTargets(args: string[]): string[] | undefined {
  const exec = args.findIndex((arg) => /^-(?:exec|ok)(?:dir)?$/.test(arg));
  if (exec >= 0 && deletion.test(executable(args[exec + 1] ?? ""))) {
    const invoked = targets(executable(args[exec + 1]!), args.slice(exec + 2));
    if (invoked) return invoked;
  }
  if (!args.includes("-delete")) return;
  const roots: string[] = [];
  for (const arg of args) {
    if (arg.startsWith("-") || arg === "!") break;
    roots.push(arg);
  }
  return roots.length ? roots : ["."];
}

/** An empty cwd means input sent to a running shell whose current directory is unknown. */
export function checkCommand(
  command: string,
  workspaceDir: string,
  cwd: string,
): string | undefined {
  const path = /^(?:[a-z]:|\\\\)/i.test(workspaceDir) ? win32 : posix;

  function resolve(dir: string, target: string): string | undefined {
    // An empty variable followed by /* can name every entry under the filesystem root.
    if (!target || /^~|[$`{}]|%[^%]+%/.test(target)) return;
    if (path === posix && /^(?:[a-z]:|\\)/i.test(target)) return;
    if (path === win32 && /^[a-z]:(?![\\/])/i.test(target)) return;
    if (!path.isAbsolute(dir) && !path.isAbsolute(target)) return;
    return path.resolve(dir, target);
  }

  function scan(text: string, dir: string, depth: number): string | undefined {
    for (const words of commands(text.replace(/\\\r?\n/g, ""))) {
      let i = 0;
      while (/^\w+=/.test(words[i] ?? "")) i++;
      let name = executable(words[i++] ?? "");
      let piped = false;
      while (wrappers.test(name)) {
        if (name === "xargs") piped = true;
        while (i < words.length && /^(?:-|\w+=)/.test(words[i]!)) {
          const flag = words[i++]!;
          if (/^-[ug]$/.test(flag) || (name === "xargs" && /^-[nIP]$/.test(flag))) i++;
        }
        name = executable(words[i++] ?? "");
      }

      const args = words.slice(i);
      if (/^(?:cd|pushd|popd|set-location)$/.test(name)) {
        const target = args.at(-1);
        dir = !target || target === "-" || name === "popd" ? "" : (resolve(dir, target) ?? "");
      } else if (shells.test(name) && depth < 3) {
        const flag = args.findIndex((arg) => /^(?:-[a-z]*c|-command|\/c)$/i.test(arg));
        if (flag < 0) continue;
        const risk = scan(args.slice(flag + 1).join(" "), dir, depth + 1);
        if (risk) return risk;
      } else if (deletion.test(name) || name === "find") {
        const paths = name === "find" ? findTargets(args) : targets(name, args);
        if (!paths) continue;
        if (piped || paths.length === 0) return unresolved;
        for (const target of paths) {
          const absolute = resolve(dir, target);
          if (!absolute || !path.isAbsolute(workspaceDir)) return unresolved;
          const relative = path.relative(workspaceDir, absolute);
          if (
            !relative ||
            relative === ".." ||
            relative.startsWith(".." + path.sep) ||
            path.isAbsolute(relative) ||
            /^\*+$/.test(relative) ||
            path.dirname(workspaceDir) === workspaceDir
          ) {
            return outside;
          }
        }
      }
    }
  }
  return scan(command, cwd, 0);
}
