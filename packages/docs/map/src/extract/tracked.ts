/** The files of the repository, as git has them. */
import { execFileSync } from "node:child_process";

/** What git tracks, and what a commit of everything here would add. */
export const trackedFiles = (repo: string): string[] => [
  ...new Set(
    execFileSync("git", ["-C", repo, "ls-files", "-co", "--exclude-standard", "-z"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    })
      .split("\0")
      .filter(Boolean),
  ),
];

/** `packages/docs/map/cli-help.json`: a command's words -> the characters its `--help` prints. */
export const HELP_FILE = "packages/docs/map/cli-help.json";
