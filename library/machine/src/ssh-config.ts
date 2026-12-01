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

/** Config keywords that introduce host blocks; matched case-insensitively, as ssh does. */
const HOST_KEYWORD = /^host\s+(.*)$/i;
const INCLUDE_KEYWORD = /^include\s+(.*)$/i;

/** A pattern entry configures other hosts instead of naming one, so it is not a target. */
const isPattern = (alias: string) => /[*?!]/.test(alias);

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
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const include = INCLUDE_KEYWORD.exec(line);
    if (include && depth < 8) {
      // One Include may name several files or globs, as ssh_config(5) allows
      // (`Include config.d/* ~/.orbstack/ssh/config`): each is read in turn.
      for (const pattern of include[1]!.trim().split(/\s+/)) {
        for (const included of readInclude(pattern)) {
          out.push(...parseHostAliases(included, readInclude, depth + 1));
        }
      }
      continue;
    }
    const host = HOST_KEYWORD.exec(line);
    if (!host) continue;
    // `Host a b c` declares several aliases for one block.
    for (const alias of host[1]!.split(/\s+/)) {
      if (alias !== "" && !isPattern(alias)) out.push(alias);
    }
  }
  return [...new Set(out)];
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
  let current: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const include = INCLUDE_KEYWORD.exec(line);
    if (include && depth < 8) {
      for (const pattern of include[1]!.trim().split(/\s+/)) {
        for (const included of readInclude(pattern)) {
          parseHostEntries(included, readInclude, depth + 1, into);
        }
      }
      continue;
    }
    const host = HOST_KEYWORD.exec(line);
    if (host) {
      current = host[1]!.split(/\s+/).filter((alias) => alias !== "" && !isPattern(alias));
      for (const alias of current) if (!into.has(alias)) into.set(alias, { alias });
      continue;
    }
    if (/^match\s/i.test(line)) {
      current = [];
      continue;
    }
    const option = /^(\S+?)\s*(?:=|\s)\s*(.*)$/.exec(line);
    if (option === null || current.length === 0) continue;
    const key = option[1]!.toLowerCase();
    const value = option[2]!.trim();
    for (const alias of current) {
      const entry = into.get(alias)!;
      if (key === "hostname" && entry.hostName === undefined) entry.hostName = value;
      else if (key === "user" && entry.user === undefined) entry.user = value;
      else if (key === "port" && entry.port === undefined) {
        const port = Number(value);
        if (Number.isInteger(port)) entry.port = port;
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
 * @pinnedKey "@prismshadow/penguin-server#SshHostEntry"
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
 * @pinnedKey "@prismshadow/penguin-server#SshHostProblem"
 */
export interface SshHostProblem {
  field: keyof SshHostEntry;
  why: "required" | "invalid";
}

/** An unquoted config token, without whitespace, control characters, comments, or quotes. */
const isToken = (value: string) => value !== "" && !/[\s\x00-\x1f\x7f#"']/.test(value);
/** Host and user tokens also exclude shell operators that can affect ProxyCommand. */
const isCommandToken = (value: string) =>
  isToken(value) && !value.startsWith("-") && !/[;&|`$<>()]/.test(value);
const isHostToken = (value: string) => isCommandToken(value) && !value.includes("\\");
/** A Windows/AD username can contain one backslash between the domain and account. */
const isUserToken = (value: string) =>
  isCommandToken(value) && /^[^\\{}]+(?:\\[^\\{}]+)?$/.test(value);

/**
 * The first thing wrong with an entry, or null. An alias cannot be a pattern or contain
 * a colon, which scp treats as a host:path separator. Host and user tokens cannot start
 * with a dash.
 */
export function validateHostEntry(entry: SshHostEntry): SshHostProblem | null {
  if (entry.alias.trim() === "") return { field: "alias", why: "required" };
  if (!isHostToken(entry.alias) || isPattern(entry.alias) || entry.alias.includes(":"))
    return { field: "alias", why: "invalid" };
  if (entry.hostName.trim() === "") return { field: "hostName", why: "required" };
  if (!isHostToken(entry.hostName)) return { field: "hostName", why: "invalid" };
  if (entry.user !== undefined && entry.user !== "" && !isUserToken(entry.user)) {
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
    !isToken(entry.identityFile)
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
const OPTION = /^(\S+)\s+(.*)$/;

/** A host block found in a config: its lines (`start` to `end`, exclusive), what it says, and whether this app wrote it. */
export interface HostBlockFound {
  start: number;
  end: number;
  entry: SshHostEntry;
  ours: boolean;
}

/**
 * The block declaring exactly `alias` — a `Host` line naming that one alias and nothing
 * else — with the options this app knows read back out of it. The block runs to the next
 * `Host` or `Match` line or the end of the file, less any trailing blank lines, and takes in
 * the marker comment above it when there is one, so replacing the block replaces the
 * comment too. A `Host a b` line is not a match: it configures two aliases at once, and
 * rewriting it as one would drop the other.
 */
export function findHostBlock(text: string, alias: string): HostBlockFound | null {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const host = HOST_KEYWORD.exec(lines[i]!.trim());
    if (!host) continue;
    const aliases = host[1]!.split(/\s+/).filter((entry) => entry !== "");
    if (aliases.length !== 1 || aliases[0] !== alias) continue;
    let end = i + 1;
    while (end < lines.length && !/^(host|match)\s/i.test(lines[end]!.trim())) end++;
    while (end > i + 1 && lines[end - 1]!.trim() === "") end--;
    const ours = i > 0 && MARKER.test(lines[i - 1]!.trim());
    const entry: SshHostEntry = { alias, hostName: "" };
    for (const raw of lines.slice(i + 1, end)) {
      const line = raw.trim();
      if (line === "" || line.startsWith("#")) continue;
      const option = OPTION.exec(line);
      if (!option) continue;
      const key = option[1]!.toLowerCase();
      const value = option[2]!.trim();
      if (key === "hostname") entry.hostName = value;
      else if (key === "user") entry.user = value;
      else if (key === "port") {
        const port = Number(value);
        if (Number.isInteger(port)) entry.port = port;
      } else if (key === "identityfile") entry.identityFile = value;
    }
    return { start: ours ? i - 1 : i, end, entry, ours };
  }
  return null;
}

/** The config with `found`'s lines replaced by a freshly rendered block. */
export function replaceHostBlock(text: string, found: HostBlockFound, block: string): string {
  const lines = text.split("\n");
  lines.splice(found.start, found.end - found.start, ...block.replace(/\n$/, "").split("\n"));
  return lines.join("\n");
}
