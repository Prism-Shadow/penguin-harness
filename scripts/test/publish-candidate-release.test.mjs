/**
 * A candidate's draft made public by the real script, against a GitHub that is a local server:
 * - a draft that carries every built file, whole, is published as a pre-release and never latest;
 * - a draft that lacks one, or holds other bytes, stays a draft, and the message names the file;
 * - a pattern that matches no built file publishes nothing: the job made less than a release holds;
 * - run again on a candidate that is public and complete, it changes nothing and succeeds;
 * - an answer that may pass (HTTP 502) is asked for again;
 * - a release, or a tag GitHub holds no draft for, is refused.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import { fileURLToPath } from "node:url";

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
