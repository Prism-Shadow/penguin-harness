/**
 * `~/.ssh/config` as this app touches it: reading it for its host aliases, and appending a
 * host block a person composed in the Machines page. We never keep a host list of our own
 * and never resolve an alias: what it means (user, host, port, key, jump host) is ssh's
 * business, applied by ssh itself every time it is handed the alias, so nothing here can go
 * stale against a config a person edits by hand. The one write is an append of a block in
 * ssh's own syntax — the same lines the person would have typed — so the file stays theirs.
 *
 * `parseHostAliases` scans the config text for candidate aliases, following `Include`
 * through a caller-supplied reader. It exists only because OpenSSH has no "list hosts"
 * command and the UI needs something to show. Pattern entries (`*`, `?`, `!`) are skipped:
 * they configure other hosts rather than name one. Pure, so it unit-tests without a
 * filesystem.
 */

import SSHConfig, { LineType, type Directive, type Line, type Section } from "ssh-config";

/** A pattern entry configures other hosts instead of naming one, so it is not a target. */
const isPattern = (alias: string) => /[*?!]/.test(alias);

function isSection(line: Line): line is Section {
  return line.type === LineType.DIRECTIVE && "config" in line;
}

function directiveTokens(value: Directive["value"]): string[] {
  if (typeof value === "string") return value === "" ? [] : [value];
  return value.map((item) => item.val).filter((val) => val !== "");
}

function directiveText(value: Directive["value"]): string {
  return typeof value === "string" ? value.trim() : directiveTokens(value).join(" ").trim();
}

/**
 * Host aliases declared in a config, in file order and de-duplicated. `readInclude` resolves
 * an `Include` argument to the included files' text (empty array when it matches nothing);
 * it is a parameter so this stays pure — the caller owns glob expansion, `~` resolution and
 * the "an unreadable include is not an error" policy.
 *
 * Depth is bounded: OpenSSH allows nested includes, and a config that includes itself would
 * otherwise spin forever.
 */
export function parseHostAliases(
  text: string,
  readInclude: (pattern: string) => string[],
  depth = 0,
): string[] {
  return parseHostEntries(text, readInclude, depth).map((entry) => entry.alias);
}

/** What one host's own block says about reaching it, for the add dialog's rows. */
export interface SshHostLines {
  alias: string;
  hostName?: string;
  user?: string;
  port?: number;
}

/**
 * Every host a config declares, with the `HostName`, `User` and `Port` its own block gives —
 * literally: no `Host *` default and no `Match` is applied, which is what resolving an alias
 * would take, and resolving is ssh's (see the module doc). A `Host a b` block speaks for both
 * aliases; an alias in two blocks takes each option from the first that sets it, as ssh does.
 * Follows `Include` like parseHostAliases, in file order.
 */
export function parseHostEntries(
  text: string,
  readInclude: (pattern: string) => string[],
  depth = 0,
  into: Map<string, SshHostLines> = new Map(),
): SshHostLines[] {
  const visitInclude = (directive: Directive) => {
    if (depth >= 8) return;
    for (const pattern of directiveTokens(directive.value)) {
      for (const included of readInclude(pattern)) {
        parseHostEntries(included, readInclude, depth + 1, into);
      }
    }
  };

  for (const node of SSHConfig.parse(text)) {
    if (node.type !== LineType.DIRECTIVE) continue;
    const param = node.param.toLowerCase();
    if (param === "include") {
      visitInclude(node);
      continue;
    }
    if (param === "match" && isSection(node)) {
      for (const child of node.config) {
        if (child.type === LineType.DIRECTIVE && child.param.toLowerCase() === "include") {
          visitInclude(child);
        }
      }
      continue;
    }
    if (param !== "host" || !isSection(node)) continue;
    const aliases = directiveTokens(node.value).filter((alias) => !isPattern(alias));
    for (const alias of aliases) if (!into.has(alias)) into.set(alias, { alias });
    for (const child of node.config) {
      if (child.type !== LineType.DIRECTIVE) continue;
      const key = child.param.toLowerCase();
      if (key === "include") {
        visitInclude(child);
        continue;
      }
      if (aliases.length === 0) continue;
      const value = directiveText(child.value);
      for (const alias of aliases) {
        const entry = into.get(alias)!;
        if (key === "hostname" && entry.hostName === undefined) entry.hostName = value;
        else if (key === "user" && entry.user === undefined) entry.user = value;
        else if (key === "port" && entry.port === undefined) {
          const port = Number(value);
          if (Number.isInteger(port)) entry.port = port;
        }
      }
    }
  }
  return [...into.values()];
}

/**
 * A remote target's stable name: the SSH identity, `<user>@<alias>`. The Linux account is
 * part of it because each account has its own `~/.penguin` — hence its own server, its own
 * accounts — so `deploy@build-box` and `root@build-box` are two machines as far as anything
 * downstream is concerned.
 * The ALIAS is used rather than the resolved hostname: it is what the user chose, it is
 * what survives a DNS or jump-host change, and two aliases for one host are two targets
 * only if the user wrote them that way.
 */
export function machineIdentity(alias: string, user: string): string {
  return user === "" ? alias : `${user}@${alias}`;
}

/** A host block as the Machines page composes it: the alias, and what ssh needs to reach it.
 */
export interface SshHostEntry {
  alias: string;
  hostName: string;
  user?: string;
  port?: number;
  identityFile?: string;
}

/**
 * Whether two entries say the same about reaching a host — what a block would be rewritten with
 * against what it says now. An empty user or key is the same as none.
 */
export function sameHostEntry(a: SshHostEntry, b: SshHostEntry): boolean {
  const said = (entry: SshHostEntry) =>
    JSON.stringify([
      entry.hostName.trim(),
      entry.user?.trim() ?? "",
      entry.port ?? null,
      entry.identityFile?.trim() ?? "",
    ]);
  return said(a) === said(b);
}

/** Which field of an entry cannot be written, and why.
 */
export interface SshHostProblem {
  field: keyof SshHostEntry;
  why: "required" | "invalid";
}

/** SSH config tokens cannot contain whitespace, controls, comments, or quotes. */
const isToken = (value: string) => value !== "" && !/[\s\x00-\x1f\x7f#"']/.test(value);
const isAlias = (value: string) =>
  value !== "." &&
  value !== ".." &&
  /^(?:[\p{L}\p{N}]\p{M}*|[._+])(?:[\p{L}\p{N}]\p{M}*|[._+-])*$/u.test(value);
// OpenSSH expands percent tokens in HostName, so literal percent signs are disallowed here.
const isHostName = (value: string) => /^[A-Za-z0-9:][A-Za-z0-9._:-]*$/.test(value);
const isUser = (value: string) =>
  !value.endsWith("\\") && /^[A-Za-z0-9._][A-Za-z0-9._@\\-]*$/.test(value);

/**
 * The first thing wrong with an entry, or null. An alias cannot be a pattern or contain
 * a colon, which scp treats as a host:path separator. Host and user tokens cannot start
 * with a dash.
 */
export function validateHostEntry(entry: SshHostEntry): SshHostProblem | null {
  if (entry.alias.trim() === "") return { field: "alias", why: "required" };
  if (!isAlias(entry.alias)) return { field: "alias", why: "invalid" };
  if (entry.hostName.trim() === "") return { field: "hostName", why: "required" };
  if (!isHostName(entry.hostName)) return { field: "hostName", why: "invalid" };
  if (entry.user !== undefined && entry.user !== "" && !isUser(entry.user)) {
    return { field: "user", why: "invalid" };
  }
  if (
    entry.port !== undefined &&
    (!Number.isInteger(entry.port) || entry.port < 1 || entry.port > 65535)
  ) {
    return { field: "port", why: "invalid" };
  }
  if (
    entry.identityFile !== undefined &&
    entry.identityFile !== "" &&
    (!isToken(entry.identityFile) || entry.identityFile.startsWith("="))
  ) {
    return { field: "identityFile", why: "invalid" };
  }
  return null;
}

/**
 * The block as ssh reads it, led by a comment naming who wrote it and when — so a person
 * reading their config later knows the lines are not theirs and may edit or drop them.
 * Options ssh would ignore for being empty are left out rather than written blank.
 *
 * It ends with `StrictHostKeyChecking accept-new`. A host added here is usually one this
 * computer has never connected to, and every connection this app makes runs in BatchMode,
 * which cannot answer ssh's "are you sure you want to continue connecting?" — so without it
 * the first install would stop at "Host key verification failed." `accept-new` records the
 * key on first use, which is what answering yes at that prompt does, and still refuses a
 * host whose key later differs from the one recorded.
 */
export function renderHostBlock(entry: SshHostEntry, at: Date): string {
  const lines = [
    `# Added by PenguinHarness on ${at.toISOString()}`,
    `Host ${entry.alias.trim()}`,
    `  HostName ${entry.hostName.trim()}`,
  ];
  if (entry.user !== undefined && entry.user !== "") lines.push(`  User ${entry.user.trim()}`);
  if (entry.port !== undefined) lines.push(`  Port ${entry.port}`);
  if (entry.identityFile !== undefined && entry.identityFile !== "") {
    lines.push(`  IdentityFile ${entry.identityFile.trim()}`);
  }
  lines.push("  StrictHostKeyChecking accept-new");
  return lines.join("\n") + "\n";
}

/** The comment `renderHostBlock` leads with; a block that carries it is one this app wrote. */
const MARKER = /^# Added by PenguinHarness on /;

/** A host block found in a config: what it says, and whether this app wrote it. */
export interface HostBlockFound {
  entry: SshHostEntry;
  ours: boolean;
}

interface LocatedSection {
  config: SSHConfig;
  index: number;
  section: Section;
  markerHolder?: { list: SSHConfig; index: number };
}

function locateHostSection(text: string, alias: string): LocatedSection | null {
  const config = SSHConfig.parse(text);
  for (let i = 0; i < config.length; i++) {
    const node = config[i]!;
    if (!isSection(node) || node.param.toLowerCase() !== "host") continue;
    const aliases = directiveTokens(node.value);
    if (aliases.length !== 1 || aliases[0] !== alias) continue;

    // A marker comment immediately before `Host` lives either at `config[i - 1]` (before the
    // first section) or as the final node of the preceding section's `.config`.
    let markerHolder: { list: SSHConfig; index: number } | undefined;
    const prev = i > 0 ? config[i - 1] : undefined;
    if (prev !== undefined) {
      const container = isSection(prev) ? prev.config : config;
      const idx = isSection(prev) ? prev.config.length - 1 : i - 1;
      const candidate = container[idx];
      if (
        candidate !== undefined &&
        candidate.type === LineType.COMMENT &&
        candidate.after === "\n" &&
        MARKER.test(candidate.content.trim())
      ) {
        markerHolder = { list: container, index: idx };
      }
    }
    return { config, index: i, section: node, ...(markerHolder ? { markerHolder } : {}) };
  }
  return null;
}

/**
 * The block declaring exactly `alias` — a `Host` line naming that one alias and nothing
 * else — read from `ssh-config`'s AST. A `Host a b` line is not a match: it configures two
 * aliases at once, and rewriting it as one would drop the other.
 */
export function findHostBlock(text: string, alias: string): HostBlockFound | null {
  const located = locateHostSection(text, alias);
  if (located === null) return null;
  const entry: SshHostEntry = { alias, hostName: "" };
  for (const child of located.section.config) {
    if (child.type !== LineType.DIRECTIVE) continue;
    const key = child.param.toLowerCase();
    const value = directiveText(child.value);
    if (key === "hostname") entry.hostName = value;
    else if (key === "user") entry.user = value;
    else if (key === "port") {
      const port = Number(value);
      if (Number.isInteger(port)) entry.port = port;
    } else if (key === "identityfile") entry.identityFile = value;
  }
  return { entry, ours: located.markerHolder !== undefined };
}

/** Replaces `found`'s section (and its marker comment, if ours) using `ssh-config` AST + stringify. */
export function replaceHostBlock(text: string, found: HostBlockFound, block: string): string {
  const located = locateHostSection(text, found.entry.alias);
  if (located === null) return text;
  const { config, section, markerHolder } = located;
  let { index } = located;

  // Preserve a trailing marker comment belonging to the next Host block, plus blank-line gaps.
  const lastChild = section.config[section.config.length - 1];
  const nextMarker =
    lastChild !== undefined &&
    lastChild.type === LineType.COMMENT &&
    lastChild.after === "\n" &&
    MARKER.test(lastChild.content.trim())
      ? lastChild
      : undefined;
  const oldTail =
    (nextMarker !== undefined ? section.config[section.config.length - 2] : lastChild) ?? section;
  // Extract only pure blank lines after the first line break (never copy inline `#` text from `.after`).
  const extraBlanks = /\r?\n((?:\r?\n)+)$/.exec(oldTail.after)?.[1] ?? "";

  const replacement = SSHConfig.parse(block);
  const newLast = replacement[replacement.length - 1];
  if (newLast !== undefined && isSection(newLast)) {
    const newTail = newLast.config[newLast.config.length - 1] ?? newLast;
    if (extraBlanks !== "") newTail.after = `\n${extraBlanks}`;
    if (nextMarker !== undefined) newLast.config.push(nextMarker);
  } else if (newLast !== undefined && extraBlanks !== "") {
    newLast.after = `\n${extraBlanks}`;
  }

  if (markerHolder !== undefined) {
    markerHolder.list.splice(markerHolder.index, 1);
    if (markerHolder.list === config && markerHolder.index < index) index--;
  }
  config.splice(index, 1, ...replacement);
  return SSHConfig.stringify(config);
}
