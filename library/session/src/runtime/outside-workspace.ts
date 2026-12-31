/**
 * Where the path of a waiting call leads, when that is outside the Session's workspace. A path
 * says little about it: a folder inside the workspace may be a link to one that is not. What a
 * command touches cannot be known before it runs, so only its working directory is looked at.
 *
 * The model chose the path and nobody has allowed it yet, so looking must do no harm: on Windows a
 * network share or a device is named and never opened, also behind a link, for opening it would
 * offer that host the sign-in; and a disk that does not answer is waited for only a moment.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { parseToolArguments } from "@prismshadow/penguin-core/interfaces";
import type { OutsidePath } from "@prismshadow/penguin-core/interfaces";

/** The argument of each built-in tool that names a place on disk. */
const PATH_ARGUMENT: Readonly<Record<string, string>> = {
  read_file: "file_path",
  edit_file: "file_path",
  write_file: "file_path",
  exec_command: "workdir",
};
const MAX_LINKS = 40;

/** Settles with the look before: one runs at a time, for each may hold one of the process's few file system threads. */
let previous: Promise<unknown> = Promise.resolve();

export async function outsideWorkspace(
  tool: string,
  argsJson: string,
  workspace: string,
  {
    rules = path as path.PlatformPath,
    linkAt = (at: string) => fs.readlink(at),
    limitMs = 1_000,
  } = {},
): Promise<OutsidePath | undefined> {
  const named = parseToolArguments(argsJson)?.[PATH_ARGUMENT[tool] ?? ""];
  if (typeof named !== "string" || named === "") return undefined;
  if (tool === "read_file" && /^https?:\/\//i.test(named)) return undefined;

  const isRemote = (at: string): boolean => rules.sep === "\\" && at.startsWith("\\\\");
  const isInside = (root: string, at: string): boolean => {
    const way = rules.relative(root, at);
    return way !== ".." && !way.startsWith(`..${rules.sep}`) && !rules.isAbsolute(way);
  };
  /** Follows `way` from `at` link by link; what does not exist stays as named. */
  const follow = async (at: string, way: string): Promise<string> => {
    const rest = way.split(rules.sep).filter(Boolean);
    for (let links = 0; rest.length > 0;) {
      const here = rules.join(at, rest.shift()!);
      const link = late || links >= MAX_LINKS ? null : await linkAt(here).catch(() => null);
      if (link === null) {
        at = here;
        continue;
      }
      links += 1;
      const leads = rules.resolve(at, link);
      if (isRemote(leads)) return rules.join(leads, ...rest);
      at = rules.parse(leads).root;
      rest.unshift(...leads.slice(at.length).split(rules.sep).filter(Boolean));
    }
    return at;
  };
  const place = (at: string): Promise<string> => {
    const { root } = rules.parse(at);
    return isRemote(at) ? Promise.resolve(at) : follow(root, at.slice(root.length));
  };

  const target = rules.resolve(workspace, named);
  /** Its time is up: nobody reads the answer any more, and the disk is left alone. */
  let late = false;
  const look = previous.then(async (): Promise<OutsidePath | undefined> => {
    const root = await place(rules.resolve(workspace));
    // What lies in the workspace by name starts there, also on a share.
    const leads = isInside(workspace, target)
      ? await follow(root, rules.relative(workspace, target))
      : await place(target);
    return isInside(root, leads) ? undefined : { path: leads };
  });
  previous = look;
  let timer: NodeJS.Timeout | undefined;
  const timeUp = new Promise<OutsidePath>((resolve) => {
    timer = setTimeout(() => {
      late = true;
      resolve({ path: target, unchecked: true });
    }, limitMs);
  });
  return Promise.race([look, timeUp]).finally(() => clearTimeout(timer));
}
