/**
 * A candidate's draft made public by the real script, against a GitHub that is a local server:
 * - a draft that carries every built file, whole, is published as a pre-release and never latest;
 * - a draft that lacks one, or holds other bytes, stays a draft, and the message names the file;
 * - a pattern that matches no built file publishes nothing: the job made less than a release holds;
 * - run again on a candidate that is public and complete, it changes nothing and succeeds;
 * - an answer that may pass (HTTP 502) is asked for again;
 * - a release, a tag GitHub holds no draft for, and one it holds two for are refused.
 * And the workflow around it: check-release takes a draft for a release still to be made, and the
 * release job's last steps, run in the order of the file with the release action's own habit of
 * publishing a pre-release before its files, end with a candidate that is public and complete.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import { fileURLToPath } from "node:url";
import { steps } from "./workflow-steps.mjs";

const script = fileURLToPath(new URL("../publish-candidate-release.mjs", import.meta.url));
const TAG = "v0.3.0-rc.1";
const BUILT = {
  "dist/penguin-linux-x64.tar.gz": "bundle",
  "dist/SHA256SUMS": "sums",
  "install.sh": "sh",
};
const cleanups = [];
after(() => cleanups.forEach((clean) => clean()));

const asset = (name, text, state = "uploaded") => ({
  name,
  state,
  size: text.length,
  digest: `sha256:${createHash("sha256").update(text).digest("hex")}`,
});
const complete = () =>
  Object.entries(BUILT).map(([file, text]) => asset(path.basename(file), text));

/** Runs the script in a folder that holds BUILT, against a repository with these releases. */
async function run(
  releases,
  { tag = TAG, files = "dist/*.tar.gz\ndist/SHA256SUMS\ninstall.sh\n", failures = 0 } = {},
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-candidate-"));
  fs.mkdirSync(path.join(root, "dist"));
  for (const [file, text] of Object.entries(BUILT)) fs.writeFileSync(path.join(root, file), text);
  const changes = [];
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, "http://github.example");
    const answer = (status, value) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    let sent = "";
    request.on("data", (chunk) => (sent += chunk));
    request.on("end", () => {
      if (failures-- > 0) return answer(502, { message: "Server Error" });
      if (pathname === "/repos/o/r/releases") return answer(200, releases);
      const [, id, assets] = /^\/repos\/o\/r\/releases\/(\d+)(\/assets)?$/.exec(pathname) ?? [];
      const release = releases.find((row) => String(row.id) === id);
      if (release === undefined) return answer(404, { message: "Not Found" });
      if (assets) return answer(200, release.assets);
      if (request.method === "PATCH") {
        changes.push(JSON.parse(sent));
        Object.assign(release, JSON.parse(sent));
      }
      return answer(200, release);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => {
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const child = spawn(process.execPath, [script, tag], {
    cwd: root,
    env: {
      PATH: process.env.PATH,
      GH_TOKEN: "unused",
      GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
      GITHUB_REPOSITORY: "o/r",
      RELEASE_FILES: files,
    },
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const status = await new Promise((resolve) => child.on("close", resolve));
  return { status, output, changes };
}

const draft = (assets, over = {}) => ({
  id: 7,
  tag_name: TAG,
  draft: true,
  prerelease: true,
  html_url: "https://github.example/r",
  assets,
  ...over,
});

it("publishes a complete draft as a pre-release that is not the latest", async () => {
  const other = draft([], { id: 3, tag_name: "v0.2.24", draft: false, prerelease: false });
  const { status, output, changes } = await run([other, draft(complete())]);
  assert.equal(status, 0, output);
  assert.deepEqual(changes, [{ draft: false, prerelease: true, make_latest: "false" }]);
});

it("leaves the draft alone and names the file when one is missing or not what was built", async () => {
  const [bundle, sums, install] = complete();
  for (const [assets, name] of [
    [[bundle, install], "SHA256SUMS"],
    [[asset(bundle.name, "bundl!"), sums, install], bundle.name],
    [[{ ...bundle, state: "starter" }, sums, install], bundle.name],
  ]) {
    const { status, output, changes } = await run([draft(assets)]);
    assert.equal(status, 1);
    assert.match(output, new RegExp(`\n {2}${name} is `));
    assert.deepEqual(changes, []);
  }
});

it("publishes nothing when a kind of file was not built", async () => {
  const files = "dist/*.tar.gz\ndesktop/*.dmg\n";
  const { status, output, changes } = await run([draft(complete())], { files });
  assert.equal(status, 1);
  assert.match(output, /desktop\/\*\.dmg/);
  assert.deepEqual(changes, []);
});

it("may be run again once the candidate is public", async () => {
  const { status, output, changes } = await run([draft(complete(), { draft: false })]);
  assert.equal(status, 0, output);
  assert.deepEqual(changes, []);
});

it("asks again after an answer that may pass", async () => {
  const { status, output, changes } = await run([draft(complete())], { failures: 2 });
  assert.equal(status, 0, output);
  assert.equal(changes.length, 1);
});

it("refuses a release, and a tag GitHub holds nothing for", async () => {
  const release = await run([draft(complete(), { tag_name: "v0.3.0" })], { tag: "v0.3.0" });
  assert.equal(release.status, 1);
  assert.deepEqual(release.changes, []);
  assert.equal((await run([])).status, 1);
});

it("refuses two drafts of one candidate, either of which may be the incomplete one", async () => {
  const { status, output, changes } = await run([draft(complete()), draft([], { id: 8 })]);
  assert.equal(status, 1);
  assert.match(output, /Delete the drafts/);
  assert.deepEqual(changes, []);
});

it("the release job ends with a candidate that is public and complete, and with a release as before", async () => {
  for (const [tag, candidate] of [
    [TAG, "true"],
    ["v0.3.0", "false"],
  ]) {
    const releases = [];
    const contexts = {
      needs: { "check-release": { outputs: { candidate } } },
      github: { event_name: "push", ref_name: tag, token: "unused" },
      steps: { notes: { outputs: {} } },
    };
    for (const step of steps("release", "Publish GitHub Release", contexts)) {
      if (step.uses?.startsWith("softprops/action-gh-release@")) {
        // The action: a draft takes the files and is published after them unless it was asked to
        // stay one; a pre-release that was not asked for as a draft is public before its files,
        // and an immutable release then takes none.
        const prerelease = step.with.prerelease === "true";
        const asked = step.with.draft === "true";
        const lost = prerelease && !asked;
        releases.push(
          draft(lost ? [] : complete(), { tag_name: step.with.tag_name, prerelease, draft: asked }),
        );
      } else {
        assert.match(step.run, /^node scripts\/publish-candidate-release\.mjs /);
        const { status, output } = await run(releases, { tag: step.env.TAG });
        assert.equal(status, 0, output);
      }
    }
    assert.equal(releases.length, 1);
    assert.equal(releases[0].draft, false, tag);
    assert.equal(releases[0].prerelease, candidate === "true");
    assert.equal(releases[0].assets.length, Object.keys(BUILT).length);
  }
});

it("a draft an earlier attempt left does not count as the published release", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-check-"));
  cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));
  const contexts = { github: { event_name: "push", ref_name: TAG, token: "unused" } };
  const [check] = steps("check-release", undefined, contexts).slice(-1);
  const exists = (isDraft) => {
    const answer = isDraft === null ? "exit 1" : `echo ${isDraft}`;
    fs.writeFileSync(path.join(root, "gh"), `#!/bin/sh\n${answer}\n`, { mode: 0o755 });
    const output = path.join(root, "output");
    fs.writeFileSync(output, "");
    const { status } = spawnSync("bash", ["-eo", "pipefail", "-c", check.run], {
      env: { PATH: `${root}:${process.env.PATH}`, GITHUB_OUTPUT: output, ...check.env },
    });
    assert.equal(status, 0);
    return fs.readFileSync(output, "utf8").trim();
  };
  assert.equal(exists(false), "exists=true");
  assert.equal(exists(true), "exists=false");
  assert.equal(exists(null), "exists=false");
});
