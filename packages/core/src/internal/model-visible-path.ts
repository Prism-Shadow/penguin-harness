/**
 * Model-visible spelling of an absolute path.
 *
 * Every path core composes for the model to read — the system prompt's App Data Dir and CWD
 * lines, `[attached image/file: …]` lines, the goal-file line, truncated-output recovery notes —
 * goes through this helper, because the model re-emits those spellings into JSON tool arguments
 * and shell commands. On Windows that spelling uses forward slashes: Node's fs APIs accept them,
 * `exec_command` runs through (Git) Bash, and the form has no JSON backslash-escaping ambiguity.
 * Win32 extended-length prefixes (`\\?\C:\…`, `\\?\UNC\server\share\…`) returned by native
 * realpath APIs are stripped first so they never turn into invalid `//?/...` paths. POSIX paths
 * pass through untouched — a backslash is a valid filename character there.
 */
export function stripWindowsExtendedPrefix(filePath: string): string {
  if (/^\\\\\?\\UNC\\/i.test(filePath)) return `\\\\${filePath.slice(8)}`;
  if (/^\\\\\?\\[A-Za-z]:\\/.test(filePath)) return filePath.slice(4);
  return filePath;
}

export function modelVisiblePath(filePath: string): string {
  if (process.platform !== "win32") return filePath;
  return stripWindowsExtendedPrefix(filePath).replaceAll("\\", "/");
}
