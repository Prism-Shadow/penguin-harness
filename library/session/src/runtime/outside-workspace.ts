/**
 * Which paths of a waiting tool call lead outside the Session's workspace.
 *
 * A path says little about where it ends: `../notes` reads like a neighbour, and a folder inside
 * the workspace may be a link to one that is not. The answer is worked out here, on the machine
 * the call will run on, and travels with the approval request, so the person is told in words.
 * Only the arguments that name a place are looked at (`pathArguments`); what a command touches
 * cannot be known before it runs, and nothing here claims to know it.
 *
 * The model chose the path, and nobody has said yes to it yet, so looking must do no harm:
 *
 * - On Windows a network share (`\\host\share`) or a device path is named as it is and never
 *   opened, also behind a link: opening it would contact that host, and may offer it the sign-in.
 * - The disk is asked without holding up the server, for a short time only. A place that does not
 *   answer (a dead network mount) is told as one that could not be checked, never as harmless.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { isFetchedUrl, pathArguments, readToolRequest } from "@prismshadow/penguin-core/interfaces";
import type { OutsidePath } from "@prismshadow/penguin-core/interfaces";

/** Links followed before a chain is taken for a loop. */
const MAX_LINKS = 40;
/** Windows itself opens no path with more links than this on the way. */
const MAX_WINDOWS_LINKS = 63;

/** How long a look may take, the wait for its turn included. */
const LOOK_LIMIT_MS = 1_000;

/**
 * A look holds one of the process's few file system threads until the disk answers, however late
 * that is. So this many run at once, and the others wait for their turn.
 */
const MAX_LOOKS = 2;
let running = 0;
/** What starts each look that waits, the oldest first. */
const waiting = new Set<() => void>();
/** The places whose look runs past its time: none is looked at again meanwhile. */
const overdue = new Set<string>();

/** A look has ended: the next one takes its place. */
function passTurn(): void {
  const [next] = waiting;
  if (next === undefined) running--;
  else {
    waiting.delete(next);
    next();
  }
}

/** What a look asks of the disk; both reject for what is not there. */
export interface Disk {
  realpath(target: string): Promise<string>;
  readlink(target: string): Promise<string>;
}

interface Look {
  /** The path rules of the system the call runs on. */
  rules: path.PlatformPath;
  disk: Disk;
  /** Set when its time is up: nobody reads the answer any more, and the disk is left alone. */
  over: boolean;
}

/** Whether an absolute path names a network share or a device: only Windows has such names. */
const isRemote = (target: string, rules: path.PlatformPath): boolean =>
  rules.sep === "\\" && target.startsWith("\\\\");

/** Whether `target` is `root` or lies in it, by name. */
function isInside(root: string, target: string, rules: path.PlatformPath): boolean {
  const inside = rules.relative(root, target);
  return !(inside === ".." || inside.startsWith(`..${rules.sep}`) || rules.isAbsolute(inside));
}

/**
 * The share or device that a link on the way to `target` leads to, with what follows it; null when
 * none does. Each link is read before anything behind it is opened. The workspace is in use already,
 * on a share or behind a link to one: the way starts there for what lies in it by name.
 */
async function remoteBehindLinks(
  target: string,
  workspace: string,
  look: Look,
): Promise<string | null> {
  const { rules, disk } = look;
  const startOf = (place: string): string =>
    isInside(workspace, place, rules) ? workspace : rules.parse(place).root;
  const wayTo = (place: string, from: string): string[] =>
    rules.relative(from, place).split(rules.sep).filter(Boolean);
  let at = startOf(target);
  let rest = wayTo(target, at);
  for (let links = 0; rest.length > 0 && links <= MAX_WINDOWS_LINKS && !look.over;) {
    const here = rules.join(at, rest.shift()!);
    let link: string;
    try {
      link = await disk.readlink(here);
    } catch (error) {
      // Not there: no link can follow. Anything else is no link, or one nobody can read.
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      at = here;
      continue;
    }
    links++;
    const leads = rules.join(rules.resolve(at, link), ...rest);
    if (isRemote(leads, rules) && !isInside(workspace, leads, rules)) return leads;
    at = startOf(leads);
    rest = wayTo(leads, at);
  }
  return null;
}

/** Where `target` leads once every link on the way is followed; what does not exist yet stays as named. */
async function landsAt(target: string, look: Look, links = MAX_LINKS): Promise<string> {
  const { rules, disk } = look;
  if (look.over) return target;
  try {
    return await disk.realpath(target);
  } catch {
    // Not there (a file to be created), or not readable: decided by its parent below.
  }
  const parent = rules.dirname(target);
  if (parent === target || look.over) return target;
  const folder = await landsAt(parent, look, links);
  if (look.over) return target;
  let link: string | null = null;
  try {
    link = await disk.readlink(target);
  } catch {
    // No link: its own name in its parent.
  }
  // A link to something not there yet: writing through it creates that.
  if (link !== null && links > 0) return landsAt(rules.resolve(folder, link), look, links - 1);
  return rules.join(folder, rules.basename(target));
}

/** Where `target` leads when that is outside `workspace`, else null; "unchecked" without an answer in time. */
async function leadsOutside(
  target: string,
  workspace: string,
  look: Look,
  limitMs: number,
): Promise<string | null | "unchecked"> {
  if (overdue.has(target)) return "unchecked";
  const work = async (): Promise<string | null> => {
    const remote =
      look.rules.sep === "\\" ? await remoteBehindLinks(target, workspace, look) : null;
    if (remote !== null) return remote;
    const root = await landsAt(workspace, look);
    // The path itself comes last: an allowed call runs on this answer.
    const lands = await landsAt(target, look);
    return isInside(root, lands, look.rules) ? null : lands;
  };
  let start!: () => void;
  const turn = new Promise<void>((resolve) => (start = resolve));
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<"unchecked">((resolve) => {
    timer = setTimeout(() => {
      look.over = true;
      // One that never got its turn leaves the queue, and says nothing about its place.
      if (!waiting.delete(start)) overdue.add(target);
      resolve("unchecked");
    }, limitMs);
  });
  const answer = turn.then(work).finally(() => {
    clearTimeout(timer);
    overdue.delete(target);
    passTurn();
  });
  if (running < MAX_LOOKS) {
    running++;
    start();
  } else waiting.add(start);
  return Promise.race([answer, late]);
}

/**
 * The path arguments of the call of `tool` that lead outside `workspace`, with where they lead, or
 * that could not be checked in time. `on` replaces the system's own path rules, disk and patience.
 */
export async function outsideWorkspace(
  tool: string,
  argsJson: string,
  workspace: string,
  on: { rules?: path.PlatformPath; disk?: Disk; limitMs?: number } = {},
): Promise<OutsidePath[]> {
  if (pathArguments(tool).length === 0) return [];
  const { rules = path, disk = fs, limitMs = LOOK_LIMIT_MS } = on;
  const root = rules.resolve(workspace);
  const outside: OutsidePath[] = [];
  for (const { name, kind, value } of readToolRequest(tool, argsJson).fields) {
    // A URL that is fetched is no place on this disk.
    if (kind !== "path" || value === "" || isFetchedUrl(tool, value)) continue;
    const target = rules.resolve(root, value);
    const leads =
      isRemote(target, rules) && !isInside(root, target, rules)
        ? target
        : await leadsOutside(target, root, { rules, disk, over: false }, limitMs);
    if (leads === "unchecked") outside.push({ argument: name, path: target, unchecked: true });
    else if (leads !== null) outside.push({ argument: name, path: leads });
  }
  return outside;
}
