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
    const who = { name: "Smoke", email: "smoke@example.com" };
    const when = { seconds: 1700000000, offset: 0 };
    const commitOid = await repo.commit({
      ref: "refs/heads/main",
      parent: null,
      prefix: "workbenches/demo",
      change: {
        kind: "replace",
        files: [
          {
            rel: "package.json",
            source: { kind: "bytes", body: new TextEncoder().encode('{"name":"demo"}\n') },
          },
          {
            rel: "index.ts",
            source: { kind: "bytes", body: new TextEncoder().encode("export default 1;\n") },
          },
        ],
      },
      message: "smoke commit",
      author: who,
      committer: who,
      when,
    });
    assert.ok(
      typeof commitOid === "string" && /^[0-9a-f]{40}$/.test(commitOid),
      `invalid commit oid: ${String(commitOid)}`,
    );

    const head = await repo.resolveHead();
    assert.equal(head.ref, "refs/heads/main");
    assert.equal(head.commit, commitOid);

    const history = await repo.walkHistory({
      fromCommit: commitOid,
      prefix: "workbenches/demo",
      limit: 10,
      maxWalk: 100,
    });
    assert.equal(history.length, 1);
    assert.equal(history[0].commit, commitOid);

    const outDir = path.join(tmp, "out");
    await fs.mkdir(outDir, { recursive: true });
    await repo.extractTree({ commitOid, prefix: "workbenches/demo", destDir: outDir });
    assert.equal(await fs.readFile(path.join(outDir, "index.ts"), "utf8"), "export default 1;\n");
  } finally {
    await repo.close();
  }
  console.log(`[agent-state-gix packed] ok (${engine.name})`);
} finally {
  await fs.rm(tmp, { recursive: true, force: true });
}
