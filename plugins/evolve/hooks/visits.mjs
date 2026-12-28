// Whether a call of a subagent went to a place: a file named where it lies, not one of the same name
// somewhere else. A Workspace may be a home folder with the Agent's own files somewhere below it.
const slashes = (text) => text.replace(/\\+/g, "/");
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Commands that hand on all there is in a folder. */
const HANDS_ON =
  /(^|\s)(rg|tar|cp|cat(?!\s*(>|<<))|xargs|rsync|grep\s+(-\S+\s+)*-\w*[rR]\w*)(\s|$)/;
/** What such a command says when it means all of the folder it runs in. */
const ALL_OF_IT = /\*|\s\.\.?(\/|\s|$)|\s-\w*[rR]|(^|\s)rg\s/;
/** What a search looks for, which is no place. */
const SOUGHT = /\b((?:grep|egrep|rg)(?:\s+-\S+)*)\s+("[^"\n]*"|'[^'\n]*')/g;
const ONE_PATH = /^\s*(\/|[A-Za-z]:)[^\s;|&]*\s*$/;
/** A copy opens what it copies, not the place it copies to. */
const COPIES_TO =
  /^((?:\S+\s+)*?(?:cp|mv|install|ln|rsync)\s)(?:(.*\s)?-t\s*\S+|(.*\S)\s+(?!-)(?:"[^"]*"|'[^']*'|\S+)\s*$)/;
/** Commands that only show names. */
const LISTS = /^(ls|find|stat)(\s|$)/;
/** A path from the root, from home, or upwards out of the folder one is in. */
const ELSEWHERE = /(^|[\s"'=])(~|\.\.|[A-Za-z]:)?\//;
/** A relative path as it stands in a command, not the end of a longer one. */
const relative = (name) => new RegExp(`(^|[\\s"'=])(\\./)?${escaped(name)}(?![\\w-]|\\.\\w)`);

/** What stands behind a folder in the paths of a command: "" for the folder itself. */
const below = (command, folder) =>
  [...command.matchAll(new RegExp(`${escaped(folder)}(/[^\\s"';|&)]*)?(?![\\w.-])`, "g"))].map(
    (m) => (m[1] ?? "").replace(/^\/+|\/+$/g, ""),
  );
/** Whether a path with `*` or `?` in it takes in a file, or the folder of one. */
const takesIn = (pattern, file) =>
  /[*?]/.test(pattern) &&
  new RegExp(
    `^${escaped(pattern)
      .replace(/(\\\*)+/g, (stars) => (stars.length > 2 ? ".*" : "[^/]*"))
      .replaceAll("\\?", "[^/]")}(/|$)`,
  ).test(file);

/**
 * Whether a call, by the texts of its arguments, reads the file `name` in the folder `at`: by its
 * path, or from within a folder on the way to it. Where nobody has a reason to be (`apart`), a
 * command that hands on such a folder is enough.
 */
export function visits(texts, { at, name, apart }) {
  const [home, file] = [at, name].map(slashes);
  const said = texts.map((text) => slashes(text).replace(SOUGHT, "$1 …"));
  const commands = said
    .flatMap((text) => text.split(/[;|&\n]+/))
    .map((c) => c.trim().replace(COPIES_TO, (_, copy, into, from) => copy + (into ?? from ?? "")));
  /** What of the file's path is left within a folder; null where it lies elsewhere. */
  const within = (folder) =>
    folder === "" ? file : file.startsWith(`${folder}/`) ? file.slice(folder.length + 1) : null;
  // An argument that is a folder and nothing else is the one the command runs in.
  const inside = [
    ...commands.filter((c) => /^cd\s/.test(c)),
    ...said.filter((t) => ONE_PATH.test(t)),
  ]
    .flatMap((c) => below(c, home))
    .map(within)
    .filter((left) => left !== null);
  // A command without a folder runs where subagents are started.
  if (!apart && !commands.some((c) => ELSEWHERE.test(c))) inside.push(file);
  return commands.some((command) => {
    const paths = below(command, home);
    if (paths.includes(file)) return true;
    if (apart && !LISTS.test(command) && paths.some((rest) => takesIn(rest, file))) return true;
    const passesOn = Boolean(apart) && HANDS_ON.test(command);
    if (passesOn && paths.some((rest) => within(rest) !== null)) return true;
    if (ELSEWHERE.test(command)) return false;
    const all = passesOn && ALL_OF_IT.test(command);
    return inside.some((left) => all || relative(left).test(command));
  });
}
