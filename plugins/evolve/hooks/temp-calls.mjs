// What a call of a subagent writes to the machine's folders for temporary files, and what it takes
// from there. Read off the text of commands and scripts, so never certain: a name that is only known
// when the command runs may be a file of his own, and is never told to be somebody else's.
import os from "node:os";
import path from "node:path";
import { argumentsOf } from "./trace.mjs";
import { visits } from "./visits.mjs";

const slashes = (text) => text.replace(/\\+/g, "/").replaceAll("/private/tmp", "/tmp");
export const roots = () => [...new Set(["/tmp", "/var/tmp", os.tmpdir()].map(slashes))];
export const isIn = (file, dir) => file === dir || file.startsWith(`${dir}/`);

/** A path as it stands in a command, with or without quotes. */
const PATH = `["']?([^\\s"'\`;|&<>()]+)`;
/** What a command or a script writes to: a file, or a folder where it says so. */
const WRITES = [
  `>\\s*${PATH}`,
  `\\btee\\s+(?:-a\\s+)?${PATH}`,
  `\\s(?:-o|-O|--output)[\\s=]+${PATH}`,
  `\\btouch\\s+${PATH}`,
  `\\bdd\\s[^;|&\\n]*\\bof=${PATH}`,
  `\\bopen\\(\\s*[rbf]*${PATH}["']\\s*,\\s*(?:mode=)?["'][wax]`,
  `\\bPath\\(\\s*[rf]*${PATH}["']\\s*\\)\\.(?:write_|open\\(\\s*["'][wax])`,
].map((rule) => new RegExp(rule, "gm"));
const UNPACKS = new RegExp(`\\s(?:-C|-d|--directory)[\\s=]+${PATH}`, "gm");
const COPIES = /(?:^|[;|&\n(]|\s)(?:cp|mv|install|ln)\s+([^;|&<>\n]+)/g;
const READS = new RegExp(
  `\\b(?:open|Path)\\(\\s*[rbf]*${PATH}["']\\s*(?:\\)|,\\s*(?:mode=)?["']r)(?!\\.(?:write_|open))`,
  "g",
);
/** The folder a command goes to, or that is an argument of its own. */
const FOLDER = /(?:(?:^|[;&\n]\s*)cd\s+["']?|^\s*(?=\/\S*\s*$))(\/[^\s"';|&]*)/g;
/** Commands that show names, say something, or do away with a file, and nothing of what is in it. */
const NAMES_ONLY =
  /^((if|while|!|then|do)\s+)*(ls|find(?!.*-exec)|stat|rm|rmdir|mkdir|du|df|echo|printf|test|\[)(\s|$)/;
const LANGUAGE = "(?:python3?|node|bash|sh|deno|bun|ruby|perl)";
/** What a program is given may be what it reads or what it writes. */
const GIVEN = new RegExp(
  `^((?:\\w+=\\S+\\s+)*${LANGUAGE}\\s+(?:-[a-zA-Z]+\\s+)*[^-\\s<]\\S*)\\s([^<]*)`,
);
const HEREDOC = /^(.*<<-?\s*["']?(\w+)["']?.*)\n([\s\S]*?)\n\s*\2(?=\s|$)/gm;
const RUNS_IT = new RegExp(`(^|[;|&]\\s*)${LANGUAGE}\\s[^;|&]*<<`);

/** A text with the paths its names stand for: `T=/tmp/a.py; python3 $T`, `p = "/tmp/a"; open(p, "w")`. */
function spelledOut(text) {
  const joined = text.replace(
    /\bos\.path\.join\(\s*(["'])([^"']+)\1\s*,\s*(["'])([^"']+)\3\s*\)/g,
    (_, quote, dir, _q, name) => `${quote}${path.posix.join(dir, name)}${quote}`,
  );
  const names = [...joined.matchAll(/\b([A-Za-z_]\w*)\s*=\s*[rf]?["']?(\/[^\s"'`;|&<>()$*?]+)/g)];
  return names.reduce(
    (all, [, name, at]) =>
      all
        .replace(new RegExp(`\\$(${name}\\b|\\{${name}\\})`, "g"), () => at)
        .replace(
          new RegExp(`\\b(open|Path)\\(\\s*${name}\\b`, "g"),
          (_, call) => `${call}("${at}"`,
        ),
    joined,
  );
}

/** Notes that go into a file are no commands; what a program is given to run is. */
const withoutNotes = (text) =>
  text.replace(HEREDOC, (all, head) => (RUNS_IT.test(head) ? all : head));

const matches = (rule, text) => [...text.matchAll(rule)].map((m) => m[1]);
/** Where files copied by `cp a b target` end up: at the target, or under it by their names. */
function copied(text) {
  return matches(COPIES, text).flatMap((said) => {
    const names = said
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/["')]/g, ""))
      .filter((word) => word && !word.startsWith("-"));
    const target = names.pop();
    if (!target || names.length === 0) return [];
    return [target, ...names.map((name) => path.posix.join(target, path.posix.basename(name)))];
  });
}

/**
 * What a call does there. `wrote`: files that are his from then on; `perhaps`: also his, though the
 * text does not say so for certain; `takes(file)`: whether he reads or runs that file. Paths may
 * hold `*` where a name was not known.
 */
export function tempCall(call, isTemp) {
  const given = argumentsOf(call.args);
  // What it is for, in words, does nothing.
  const { description: _, file_path, ...does } = given;
  const tool = typeof file_path === "string" ? slashes(file_path) : null;
  const texts = Object.values(does).map((v) => spelledOut(slashes(String(v))));
  const cwd = tool
    ? null
    : texts
        .flatMap((text) => matches(FOLDER, text))
        .map((dir) => dir.replace(/\/+$/, ""))
        .find(isTemp);
  const at = (file) => {
    const named = file.replace(/\$\{?\w+\}?|\{[^}]*\}|%\w|\?/g, "*");
    const whole = named.startsWith("/") ? named : cwd && path.posix.join(cwd, named);
    return whole && isTemp(whole) ? path.posix.normalize(whole).replace(/\/+$/, "") : null;
  };
  const there = (files) => files.map(at).filter((file) => file && !roots().includes(file));
  const commands = tool
    ? []
    : texts.map((text) =>
        withoutNotes(text)
          .split(/(?<=[;|&\n])/)
          .filter((command) => !NAMES_ONLY.test(command.trim())),
      );
  const handed = commands.flat().map((command) => GIVEN.exec(command.trim())?.[2] ?? "");
  const said = commands.map((list) =>
    list
      .map((command) => {
        const program = GIVEN.exec(command.trim());
        return program ? command.replace(program[2], () => " ") : command;
      })
      .join(""),
  );
  const opened = there(texts.flatMap((text) => matches(READS, text)));
  return {
    wrote: there([
      ...(call.name === "write_file" && tool ? [tool] : []),
      ...texts.flatMap((text) => [
        ...WRITES.flatMap((rule) => matches(rule, text)),
        ...copied(text),
      ]),
    ]),
    perhaps: [
      // Whatever was unpacked, even right into the folder for all.
      ...texts.flatMap((text) => matches(UNPACKS, text).map(at)).filter(Boolean),
      ...there(handed.flatMap((text) => text.split(/[\s"'=]+/)).filter((w) => w.includes("/"))),
    ],
    takes(file) {
      if (tool) return (call.name !== "write_file" && tool === file) || opened.includes(file);
      const root = roots().find((dir) => isIn(file, dir));
      const name = file.slice(root.length + 1);
      return visits(said, { at: root, name, apart: true }) || opened.includes(file);
    },
  };
}
