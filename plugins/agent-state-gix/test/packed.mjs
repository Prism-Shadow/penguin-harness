#!/usr/bin/env node
/**
 * Offline smoke test for an installed `@penguinharness/agent-state-gix` facade + its host target
 * backing package: opens a fresh bare repo with zero PATH git and zero network, commits files,
 * walks history, and extracts them back byte-for-byte.
 *
 * Usage: node plugins/agent-state-gix/test/packed.mjs <path-to-@penguinharness/agent-state-gix>
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const pluginDir = process.argv[2];
if (!pluginDir) {
  console.error("Usage: node packed.mjs <path-to-@penguinharness/agent-state-gix>");
  process.exit(1);
}

const entry = path.resolve(pluginDir, "dist", "index.js");
const mod = await import(pathToFileURL(entry).href);
const logs = [];
const engine = mod.openGixGitEngine({
  cacheDir: path.join(os.tmpdir(), "agent-state-gix-packed-cache"),
  log: (line) => logs.push(line),
});

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "agent-state-gix-packed-"));
try {
  const gitdir = path.join(tmp, "agent_state.git");
  await fs.mkdir(path.join(gitdir, "objects"), { recursive: true });
  await fs.mkdir(path.join(gitdir, "refs", "heads"), { recursive: true });
  await fs.writeFile(path.join(gitdir, "HEAD"), "ref: refs/heads/main\n");
  await fs.writeFile(
    path.join(gitdir, "config"),
    "[core]\n\trepositoryformatversion = 0\n\tfilemode = false\n\tbare = true\n",
  );
  const repo = await engine.open(gitdir);
  try {
    const who = {
      name: "Smoke",
      email: "smoke@example.com",
      when: { seconds: 1700000000, offset: 0 },
    };
    const c1 = await repo.commit({
      prefix: "workbenches/demo",
      change: {
        kind: "replace",
        files: [
          { rel: "package.json", body: new TextEncoder().encode('{"name":"demo"}\n') },
          { rel: "index.ts", body: new TextEncoder().encode("export default 1;\n") },
        ],
      },
      message: "smoke commit",
      author: who,
      committer: who,
    });
    assert.ok(c1.commit && /^[0-9a-f]{40}$/.test(c1.commit), `invalid commit oid: ${c1.commit}`);

    const history = await repo.walkHistory({ prefix: "workbenches/demo" });
    assert.equal(history.length, 1);
    assert.equal(history[0].commit, c1.commit);

    const outDir = path.join(tmp, "out");
    await fs.mkdir(outDir, { recursive: true });
    await repo.extractTree(c1.commit, "workbenches/demo", outDir);
    assert.equal(await fs.readFile(path.join(outDir, "index.ts"), "utf8"), "export default 1;\n");
  } finally {
    await repo.close();
  }
  console.log(`[agent-state-gix packed] ok (${engine.name})`);
} finally {
  await fs.rm(tmp, { recursive: true, force: true });
}
