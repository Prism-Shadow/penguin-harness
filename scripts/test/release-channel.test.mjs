/**
 * What the release workflow publishes a tag as:
 * - `v0.3.0` is a release and `v0.3.0-rc.1` a candidate of it;
 * - any other tag is refused before a job builds anything: another pre-release word, a candidate
 *   without its dot or counted from 0, a number with a leading zero, no `v`;
 * - a candidate's Release text installs that very candidate on every channel, and there is none
 *   for a release, whose text is its changelog folder's.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { candidateNotes, releaseChannel } from "../release-channel.mjs";

const script = fileURLToPath(new URL("../release-channel.mjs", import.meta.url));
const resolve = (tag) =>
  spawnSync(process.execPath, [script, "resolve", tag], { encoding: "utf8" });

it("tells a release from a candidate, as the workflow reads it", () => {
  assert.equal(resolve("v0.3.0").stdout, "candidate=false\n");
  assert.equal(resolve("v0.3.0-rc.1").stdout, "candidate=true\n");
  assert.equal(releaseChannel("v0.3.0-rc.12").release, "0.3.0");
});

for (const tag of [
  "v0.3.0-beta.1",
  "v0.3.0-rc1",
  "v0.3.0-rc.0",
  "v0.3.0-rc.01",
  "v0.3.0-rc.1.2",
  "v0.3",
  "0.3.0-rc.1",
  "",
]) {
  it(`refuses the tag "${tag}" before anything is built`, () => {
    const run = resolve(tag);
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.match(run.stderr, /neither a release/);
  });
}

it("a candidate's text installs that candidate, whichever way it is installed", () => {
  const text = candidateNotes("v0.3.0-rc.2");
  assert.match(text, /download\/v0\.3\.0-rc\.2\/install\.sh/);
  assert.match(text, /download\/v0\.3\.0-rc\.2\/install\.ps1/);
  assert.match(text, /penguin update --release v0\.3\.0-rc\.2/);
  assert.match(text, /@prismshadow\/penguin-cli@0\.3\.0-rc\.2/);
  assert.match(text, /tree\/v0\.3\.0-rc\.2\/changelog\/unreleased/);
});

it("writes no candidate's text for a release", () => {
  assert.throws(() => candidateNotes("v0.3.0"), /RELEASE\.md/);
});
