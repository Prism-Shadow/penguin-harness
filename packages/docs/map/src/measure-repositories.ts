/**
 * Counts the lines of source of the other public repositories on the map and writes them to
 * `map/repositories.json`, with the day and each commit. Run by hand, because the site's build has
 * no network: `pnpm --filter @prismshadow/penguin-docs map:measure-repositories`. It clones each
 * repository into one folder it makes in the temp folder, and deletes that folder.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { loadContent } from "./atlas";
import { countSource, REPOSITORIES_FILE, THIS_REPOSITORY } from "./extract/repositories";
import type { RepositorySnapshot } from "./extract/repositories";

const MAP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const run = promisify(execFile);
// No credentials: a repository that is not public must fail here rather than be counted.
const git = async (...args: string[]) =>
  (
    await run("git", ["-c", "credential.helper=", ...args], {
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_LFS_SKIP_SMUDGE: "1" },
      maxBuffer: 64 * 1024 * 1024,
    })
  ).stdout.trim();

const { nodes } = await loadContent(path.join(MAP_ROOT, "content"));
const wanted = nodes.flatMap(({ id, kind, links }) =>
  kind === "repository" && id !== THIS_REPOSITORY ? [{ id, href: links![0]!.href }] : [],
);
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "harness-map-repositories-"));
try {
  const counted = await Promise.all(
    wanted.map(async ({ id, href }) => {
      const at = path.join(folder, path.basename(id));
      await git("clone", "--quiet", "--depth", "1", href, at);
      const files = (await git("-C", at, "ls-files", "-z")).split("\0").filter(Boolean);
      const commit = await git("-C", at, "rev-parse", "HEAD");
      return [path.basename(id), { commit, lines: countSource(at, files) }] as const;
    }),
  );
  const snapshot: RepositorySnapshot = {
    measured: new Date().toISOString().slice(0, 10),
    repositories: Object.fromEntries(counted.sort(([a], [b]) => (a < b ? -1 : 1))),
  };
  fs.writeFileSync(
    path.join(MAP_ROOT, path.basename(REPOSITORIES_FILE)),
    `${JSON.stringify(snapshot, null, 2)}\n`,
  );
  for (const [name, { lines }] of counted) console.log(`${lines}\t${name}`);
} finally {
  fs.rmSync(folder, { recursive: true, force: true });
}
