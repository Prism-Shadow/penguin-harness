// Whether a call of a subagent went to a place: a file named where it lies, not one of the same name
// somewhere else. A Workspace may be a home folder with the Agent's own files somewhere below it.
const slashes = (text) => text.replace(/\\+/g, "/");
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Commands that hand on all there is in a folder. */
const HANDS_ON = /(^|\s)(rg|tar|cp|cat|xargs|rsync|grep\s+(-\S+\s+)*-\w*[rR]\w*)(\s|$)/;
/** A path from the root, from home, or upwards out of the folder one is in. */
const ELSEWHERE = /(^|[\s"'=])(~|\.\.|[A-Za-z]:)?\//;
/** A relative path as it stands in a command, not the end of a longer one. */
const relative = (name) => new RegExp(`(^|[\\s"'=])(\\./)?${escaped(name)}(?![\\w-]|\\.\\w)`);

/** What stands behind a folder in the paths of a command: "" for the folder itself. */
const below = (command, folder) =>
  [...command.matchAll(new RegExp(`${escaped(folder)}(/[^\\s"';|&)]*)?(?![\\w.-])`, "g"))].map(
    (m) => (m[1] ?? "").replace(/^\/+|\/+$/g, ""),
  );
/** The folder a path stands for, without what it only filters by. */
const folderOf = (rest) => (/[*?]/.test(rest) ? rest.replace(/(^|\/)[^/]*[*?].*$/, "") : rest);

/**
 * Whether a call, by the texts of its arguments, reads the file `name` in the folder `at`: by its
 * path, or from within a folder on the way to it. Where nobody has a reason to be (`apart`), a
 * command that hands on such a folder is enough.
 */
export function visits(texts, { at, name, apart }) {
  const [home, file] = [at, name].map(slashes);
  const commands = texts.flatMap((text) => slashes(text).split(/[;|&\n]+/)).map((c) => c.trim());
  /** What of the file's path is left within a folder; null where it lies elsewhere. */
  const within = (folder) =>
    folder === "" ? file : file.startsWith(`${folder}/`) ? file.slice(folder.length + 1) : null;
  // A folder that stands alone is one the command runs in.
  const inside = commands
    .filter((c) => /^(cd\s|["']?(\/|[A-Za-z]:)[^\s]*$)/.test(c))
    .flatMap((c) => below(c, home))
    .map(within)
    .filter((left) => left !== null);
  // A command without a folder runs where subagents are started.
  if (!apart && !commands.some((c) => ELSEWHERE.test(c))) inside.push(file);
  return commands.some((command) => {
    const paths = below(command, home);
    if (paths.includes(file)) return true;
    const passesOn = Boolean(apart) && HANDS_ON.test(command);
    if (passesOn && paths.some((rest) => within(folderOf(rest)) !== null)) return true;
    if (ELSEWHERE.test(command)) return false;
    return inside.some((left) => passesOn || relative(left).test(command));
  });
}
