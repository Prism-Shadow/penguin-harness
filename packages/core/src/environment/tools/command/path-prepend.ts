/**
 * Putting directories at the FRONT or END of PATH for something the harness spawns.
 *
 * Two mechanisms, matched to whether the child runs a login profile:
 * - {@link prependPathEnv} and {@link appendPathEnv} assemble the child environment's `PATH`
 *   directly (dropping empty components and deduplicating so an inherited fallback entry never
 *   stays ahead of a host tool). That is the entire mechanism for directly spawned processes
 *   (hook scripts) and for shells invoked without a profile (`pwsh -NoProfile`, `cmd /d`), so
 *   Windows and PowerShell never interpolate filesystem paths into shell source text.
 * - Login shells (`bash -lc`, `zsh -lc`, `sh -lc`, `fish -lc`, `nu -lc`) run system and user
 *   profiles that prepend or replace `PATH`. {@link pathShellPrefix} emits the post-profile
 *   statement that strips empty components, removes earlier copies of the managed directories,
 *   prepends the front directories, and appends the fallback directories at the tail.
 *
 * Nothing here has an opinion about WHAT is prepended or appended: the caller supplies the
 * directories (see `EnvironmentConfig.pathPrepend` and `ripgrep.ts`).
 */
import path from "node:path";

function pathDelimiter(platform: NodeJS.Platform): string {
  return platform === "win32" ? path.win32.delimiter : path.posix.delimiter;
}

/**
 * Merges environment layers in precedence order (`layers[0]` lowest, `layers[last]` highest).
 * On Windows, environment names are case-insensitive, so a later layer setting `PATH` (even to
 * `""`) replaces an earlier layer's `Path` rather than leaving two case-variant keys behind.
 */
export function mergeEnvLayers(
  layers: readonly NodeJS.ProcessEnv[],
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  if (platform !== "win32") {
    return Object.assign({}, ...layers) as NodeJS.ProcessEnv;
  }
  const out: NodeJS.ProcessEnv = {};
  const keyByUpper = new Map<string, string>();
  for (const layer of layers) {
    for (const [k, v] of Object.entries(layer)) {
      const upper = k.toUpperCase();
      const prev = keyByUpper.get(upper);
      if (prev !== undefined && prev !== k) {
        delete out[prev];
      }
      keyByUpper.set(upper, k);
      out[k] = v;
    }
  }
  return out;
}

/**
 * Resolves which environment key represents PATH. On Windows, environment lookup is
 * case-insensitive: the last matching key wins (preserving an intentional `""` override) and
 * earlier case-variants are removed; on POSIX, only exact `PATH` is read, so `Path` is untouched.
 */
function resolvePathEnvKey(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): { key: string; base: NodeJS.ProcessEnv; current: string } {
  if (platform !== "win32") {
    return { key: "PATH", base: { ...env }, current: env.PATH ?? "" };
  }
  const matches = Object.keys(env).filter((name) => name.toUpperCase() === "PATH");
  const key = matches.at(-1) ?? "PATH";
  const current = matches.length > 0 ? (env[key] ?? "") : "";
  const base: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) {
    if (k.toUpperCase() === "PATH" && k !== key) continue;
    base[k] = v;
  }
  return { key, base, current };
}

function normalizeCompareKey(dir: string, platform: NodeJS.Platform): string {
  if (platform === "win32") {
    const unified = dir.replaceAll("/", "\\");
    const trimmed = unified.replace(/\\+$/, "");
    return (/^[A-Za-z]:$/.test(trimmed) ? `${trimmed}\\` : trimmed).toLowerCase();
  }
  return dir.length > 1 ? dir.replace(/\/+$/, "") || "/" : dir;
}

function usableEnvDirs(
  dirs: readonly string[],
  delim: string,
  platform: NodeJS.Platform,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const dir of dirs) {
    if (dir === "" || dir.includes(delim) || dir.includes("\0")) continue;
    const key = normalizeCompareKey(dir, platform);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(dir);
  }
  return out;
}

/**
 * `env` with `dirs` at the front of its PATH entry — a new object; the argument is not
 * touched. Empty components and directories containing the platform PATH delimiter are
 * discarded, and existing occurrences of `dirs` are deduplicated into the front position.
 */
export function prependPathEnv(
  env: NodeJS.ProcessEnv,
  dirs: readonly string[],
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const delim = pathDelimiter(platform);
  const valid = usableEnvDirs(dirs, delim, platform);
  if (valid.length === 0) return env;
  const { key, base, current } = resolvePathEnvKey(env, platform);
  const managed = new Set(valid.map((d) => normalizeCompareKey(d, platform)));
  const rest = current
    .split(delim)
    .filter((part) => part !== "" && !managed.has(normalizeCompareKey(part, platform)));
  base[key] = [...valid, ...rest].join(delim);
  return base;
}

/**
 * `env` with `dirs` at the END of its PATH entry — a new object; the argument is not
 * touched. Empty components and directories containing the platform PATH delimiter are
 * discarded, and any earlier occurrences of `dirs` are removed before appending so a host
 * directory later in `PATH` always outranks a fallback directory inherited from an outer session.
 */
export function appendPathEnv(
  env: NodeJS.ProcessEnv,
  dirs: readonly string[],
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const delim = pathDelimiter(platform);
  const valid = usableEnvDirs(dirs, delim, platform);
  if (valid.length === 0) return env;
  const { key, base, current } = resolvePathEnvKey(env, platform);
  const managed = new Set(valid.map((d) => normalizeCompareKey(d, platform)));
  const head = current
    .split(delim)
    .filter((part) => part !== "" && !managed.has(normalizeCompareKey(part, platform)));
  base[key] = [...head, ...valid].join(delim);
  return base;
}

/**
 * Bourne-family login shells that take POSIX parameter expansion and `export PATH=...`.
 */
const BOURNE_SHELLS = new Set(["bash", "sh", "zsh", "ksh", "ksh93", "mksh", "dash", "ash"]);

/** A string as one POSIX shell word: single-quoted, with each embedded quote spliced as `'\''`. */
function posixQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/** A string as a fish single-quoted literal, where only `\` and `'` are special. */
function fishQuote(value: string): string {
  return `'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;
}

/** A string as a Nushell raw literal `r#'...'#` with enough `#` fences that `value` cannot close it. */
function nuRawQuote(value: string): string {
  let hashes = "#";
  while (value.includes(`'${hashes}`)) hashes += "#";
  return `r${hashes}'${value}'${hashes}`;
}

/**
 * Normalizes a directory for a `: `-separated POSIX/MSYS login shell (`sh`/`bash`/`zsh`/`fish`):
 * - On Windows (Git Bash / MinGit), rewrites `C:\dir\bin\` to `/c/dir/bin` so `:` in `C:` never
 *   splits `PATH` into a relative `C` entry and `\dir\bin`.
 * - Strips trailing slashes on non-root paths so deduplication matches canonical entries.
 * - Rejects empty strings, `.`, NULs, newlines, and paths containing literal `:`.
 */
function normalizePosixShellDir(dir: string, platform: NodeJS.Platform): string | null {
  if (dir === "" || dir === "." || dir.includes("\0") || dir.includes("\n")) return null;
  let mapped = dir;
  if (platform === "win32") {
    const drive = /^([A-Za-z]):(?:[\\/](.*))?$/.exec(dir);
    if (drive) {
      const rest = (drive[2] ?? "").replaceAll("\\", "/").replace(/\/+$/, "");
      mapped = rest === "" ? `/${drive[1]!.toLowerCase()}` : `/${drive[1]!.toLowerCase()}/${rest}`;
    }
  }
  if (mapped.length > 1) {
    mapped = mapped.replace(/\/+$/, "") || "/";
  }
  if (mapped === "" || mapped === "." || mapped.includes(":")) return null;
  return mapped;
}

function collectPosixShellDirs(
  prependDirs: readonly string[],
  appendDirs: readonly string[],
  platform: NodeJS.Platform,
): { prepend: string[]; append: string[]; all: string[] } {
  const prepend: string[] = [];
  const seenPrepend = new Set<string>();
  for (const raw of prependDirs) {
    const dir = normalizePosixShellDir(raw, platform);
    if (dir === null || seenPrepend.has(dir)) continue;
    seenPrepend.add(dir);
    prepend.push(dir);
  }
  const append: string[] = [];
  const seenAppend = new Set<string>(seenPrepend);
  for (const raw of appendDirs) {
    const dir = normalizePosixShellDir(raw, platform);
    if (dir === null || seenAppend.has(dir)) continue;
    seenAppend.add(dir);
    append.push(dir);
  }
  return { prepend, append, all: [...prepend, ...append] };
}

/**
 * Normalizes a directory for Nushell (`nu` / `nu.exe`), preserving native Windows drive (`C:\…`)
 * and UNC (`\\server\share\…`) paths on `win32` while rejecting the platform PATH delimiter.
 */
function normalizeNuDir(
  dir: string,
  platform: NodeJS.Platform,
): { value: string; key: string } | null {
  const delim = pathDelimiter(platform);
  if (
    dir === "" ||
    dir === "." ||
    dir.includes("\0") ||
    dir.includes("\n") ||
    dir.includes(delim)
  ) {
    return null;
  }
  if (platform === "win32") {
    const unified = dir.replaceAll("/", "\\");
    const trimmed = unified.replace(/\\+$/, "");
    const value = /^[A-Za-z]:$/.test(trimmed) ? `${trimmed}\\` : trimmed;
    if (value === "" || value === ".") return null;
    return { value, key: value.toLowerCase() };
  }
  const value = dir.length > 1 ? dir.replace(/\/+$/, "") || "/" : dir;
  if (value === "" || value === ".") return null;
  return { value, key: value };
}

function collectNuDirs(
  prependDirs: readonly string[],
  appendDirs: readonly string[],
  platform: NodeJS.Platform,
): { prepend: string[]; append: string[]; allKeys: string[] } {
  const prepend: string[] = [];
  const seenPrepend = new Set<string>();
  for (const raw of prependDirs) {
    const norm = normalizeNuDir(raw, platform);
    if (norm === null || seenPrepend.has(norm.key)) continue;
    seenPrepend.add(norm.key);
    prepend.push(norm.value);
  }
  const append: string[] = [];
  const seenAppend = new Set<string>(seenPrepend);
  for (const raw of appendDirs) {
    const norm = normalizeNuDir(raw, platform);
    if (norm === null || seenAppend.has(norm.key)) continue;
    seenAppend.add(norm.key);
    append.push(norm.value);
  }
  return { prepend, append, allKeys: [...seenAppend] };
}

/**
 * Combined post-profile shell statement that places `prependDirs` at the front and `appendDirs`
 * at the end of `PATH` for login shells (`bash`/`sh`/`zsh`/…, `fish`, `nu`).
 *
 * Returns `""` when there are no usable directories, or for shells invoked without a login
 * profile (`pwsh`, `powershell`, `cmd`) and unknown `PENGUIN_SHELL` basenames — those receive
 * their final `PATH` through the child environment instead, avoiding shell-source interpolation.
 *
 * Design invariants:
 * - Bourne shells split `PATH` using fixed `:` parameter expansions ONLY (`${_ph_rem%%:*}`,
 *   `${_ph_rem#*:}`), normalize multiple trailing slashes while preserving `/`, and compare each
 *   segment against single-quoted directory literals outside `${...}` so characters like `}`, `*`,
 *   or `[` in an install path can never break `zsh` or glob-match in `sh`.
 * - Fish converts empty `PATH` segments (`PATH=""`) into `.` before user code runs, so the `fish`
 *   filter discards both empty strings and `.` to prevent workspace CWD lookup.
 * - Nushell preserves native Windows drive/UNC paths on `win32` and compares normalized keys.
 */
export function pathShellPrefix(
  shellName: string,
  prependDirs: readonly string[],
  appendDirs: readonly string[],
  platform: NodeJS.Platform = process.platform,
): string {
  if (shellName === "fish") {
    const { prepend, append, all } = collectPosixShellDirs(prependDirs, appendDirs, platform);
    if (all.length === 0) return "";
    const allQ = all.map(fishQuote).join(" ");
    const preQ = prepend.map(fishQuote).join(" ");
    const appQ = append.map(fishQuote).join(" ");
    const parts = ["$_ph_p"];
    if (preQ !== "") parts.unshift(preQ);
    if (appQ !== "") parts.push(appQ);
    return (
      `set -l _ph_p; ` +
      `for _ph_e in $PATH; set -l _ph_t (string replace -r '(?<=.)/+$' '' -- "$_ph_e"); ` +
      `test -n "$_ph_t"; and test "$_ph_t" != "."; and not contains -- "$_ph_t" ${allQ}; and set -a _ph_p "$_ph_e"; end; ` +
      `set -gx PATH ${parts.join(" ")}; ` +
      `set -e _ph_p _ph_e _ph_t; `
    );
  }

  if (shellName === "nu") {
    const { prepend, append, allKeys } = collectNuDirs(prependDirs, appendDirs, platform);
    if (allKeys.length === 0) return "";
    const keysQ = allKeys.map(nuRawQuote).join(", ");
    const preQ = prepend.map(nuRawQuote).join(", ");
    const appQ = append.map(nuRawQuote).join(", ");
    const keyExpr =
      platform === "win32"
        ? `let u = ($p | str replace --all '/' '\\'); let t = ($u | str trim --right --char '\\'); (if ($t =~ '^[A-Za-z]:$') { $"($t)\\" } else { $t } | str downcase)`
        : `let t = ($p | str trim --right --char '/'); (if ($t | is-empty) { '/' } else { $t })`;
    return (
      `$env.PATH = ([${preQ}] | append (($env.PATH? | default [] | each {|x| $x | split row (char esep)} | flatten) | ` +
      `where {|p| if ($p | is-empty) or ($p == '.') { false } else { let k = (${keyExpr}); $k not-in [${keysQ}] }}) | ` +
      `append [${appQ}]); `
    );
  }

  if (!BOURNE_SHELLS.has(shellName)) return "";

  const { prepend, append, all } = collectPosixShellDirs(prependDirs, appendDirs, platform);
  if (all.length === 0) return "";

  const neChecks = all.map((dir) => `[ "$_ph_s" != ${posixQuote(dir)} ]`).join(" && ");
  const preJoined = prepend.map(posixQuote).join(":");
  const appJoined = append.map(posixQuote).join(":");
  let assemble = "";
  if (preJoined !== "" && appJoined !== "") {
    assemble = `_ph_out=${preJoined}\${_ph_out:+":$_ph_out"}; _ph_out="$_ph_out":${appJoined}; `;
  } else if (preJoined !== "") {
    assemble = `_ph_out=${preJoined}\${_ph_out:+":$_ph_out"}; `;
  } else {
    assemble = `_ph_out=\${_ph_out:+"$_ph_out:"}${appJoined}; `;
  }

  return (
    `_ph_out=""; _ph_rem="\${PATH-}:"; ` +
    `while [ -n "$_ph_rem" ]; do ` +
    `_ph_s="\${_ph_rem%%:*}"; _ph_rem="\${_ph_rem#*:}"; ` +
    `while [ "$_ph_s" != "/" ] && [ "\${_ph_s%/}" != "$_ph_s" ]; do _ph_s="\${_ph_s%/}"; done; ` +
    `if [ -n "$_ph_s" ] && ${neChecks}; then _ph_out="\${_ph_out:+$_ph_out:}$_ph_s"; fi; ` +
    `done; ` +
    assemble +
    `export PATH="$_ph_out"; unset _ph_out _ph_rem _ph_s; `
  );
}

/** Single-sided wrapper placing `dirs` at the front of `PATH` in login shells. */
export function pathPrependPrefix(
  shellName: string,
  dirs: readonly string[],
  platform: NodeJS.Platform = process.platform,
): string {
  return pathShellPrefix(shellName, dirs, [], platform);
}

/** Single-sided wrapper placing `dirs` at the end of `PATH` in login shells. */
export function pathAppendPrefix(
  shellName: string,
  dirs: readonly string[],
  platform: NodeJS.Platform = process.platform,
): string {
  return pathShellPrefix(shellName, [], dirs, platform);
}
