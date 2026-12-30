/**
 * A cleanup command reaches approval before a shell runs.
 * - An unresolved path could turn a temporary directory cleanup into a root glob.
 * - Absolute, relative and wildcard targets must stay strictly inside the Workspace.
 * - Shell wrappers, working directory changes and Windows commands matter too.
 * - Quoted examples, comments and scoped cleanups do not interrupt ordinary work.
 */
import { describe, expect, it } from "vitest";
import { checkCommand } from "../src/check.js";

const workspace = "/home/reviewer/project";
const check = (text: string, cwd = workspace) => checkCommand(text, workspace, cwd);

describe("recursive deletion preflight", () => {
  it("asks before an unresolved cleanup target can expand outside the workspace", () => {
    for (const command of [
      'case_dir=$(prepare)\ntest -n "$case_dir"\nrm -rf "$case_dir"/*',
      'rm -fr -- "${root}/cache"',
      "rm -R $(get_workspace)/*",
      "sudo -n /bin/rm --recursive --force ~",
      "find . -name cache | xargs rm -rf",
      'find "$case_dir" -mindepth 1 -delete',
      "find /home -exec rm -rf {} +",
    ]) {
      expect(check(command), command).toBeDefined();
    }
  });

  it("checks every target and treats the whole workspace as protected", () => {
    for (const command of [
      "rm -rf /",
      "rm -rf /home",
      "find /Users -delete",
      "env RUN=1 rm -r dist /Users",
      "rm --recursive /home/reviewer/project-backup",
      "rm -rf ./*",
      "rm -rf build/..",
      "rm -rf ../../personal",
      "rm -rf /Applications /Library /System /Volumes /opt /usr",
    ]) {
      expect(check(command), command).toBeDefined();
    }
  });

  it("checks shell payloads and uses the working directory only when known", () => {
    expect(check(`bash -lc 'echo setup && rm -Rf /*'`)).toBeDefined();
    expect(check("cd / && rm -rf home")).toBeDefined();
    expect(check("cd - && rm -rf cache")).toBeDefined();
    expect(check("rm -rf cache", "/tmp")).toBeDefined();
    expect(check("rm -rf cache\n", "")).toBeDefined();
    expect(check("rm -rf ../cache", workspace + "/build")).toBeUndefined();
  });

  it("recognizes recursive Windows deletions even on a non-Windows host", () => {
    const win = (cmd: string) => checkCommand(cmd, "C:\\Work", "C:\\Work");
    expect(win("cmd /c rd /s/q C:\\Users")).toBeDefined();
    expect(win('Remove-Item -Path "$env:TEMP\\*" -Recurse -Force')).toBeDefined();
    expect(win("del /S /Q ..\\personal\\*")).toBeDefined();
    expect(win("rmdir /s /q c:\\work\\dist")).toBeUndefined();
  });

  it("leaves ordinary commands and scoped cleanup alone", () => {
    for (const command of [
      'echo "rm -rf /home"; printf "rm -rf /*"',
      "echo rm -rf /home # rm -rf /*",
      "pnpm build && rm -rf ./dist/* '.old files' && pnpm test",
      "cd packages && rm -rf dist",
      "rm -rf -- /home/reviewer/project/cache",
      "rm -f output.log",
      "find ./cache -type f -delete",
      "find /home -name cache -print",
    ]) {
      expect(check(command), command).toBeUndefined();
    }
  });
});
