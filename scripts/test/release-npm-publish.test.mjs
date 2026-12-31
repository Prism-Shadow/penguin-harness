/**
 * What release.yml's npm job publishes, in which order and under which dist-tag: its own steps, in
 * the order of the file and with the values it gives them, run in a small workspace whose `npm` and
 * `pnpm` publish to a registry that is a file. That registry serves the plugin and the server only
 * some questions after it took them, as npm does.
 * - a candidate publishes everything under `rc`, and `latest` stays where it was;
 * - a release publishes everything under `latest`, and nothing twice when run again;
 * - the plugin with its own version is served before a package that asks for it is published, and
 *   the CLI goes out once npm serves the server;
 * - a tag whose kind was decided otherwise, or not at all, publishes nothing, and neither does a
 *   job that may not publish the plugin while npm lacks it;
 * - the plugin's version is on npm with other bytes: said, and the rest goes out;
 * - npm's `latest` of the plugin is only ever moved, or asked to be moved, forward: a release whose
 *   plugin a candidate already published names the command, an older release run again does not, and
 *   a hotfix below a candidate's plugin still goes out.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import { fileURLToPath } from "node:url";
import { steps } from "./workflow-steps.mjs";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const roots = [];
after(() => roots.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const PLUGIN = "@penguinharness/computer-use";
const OTHER = "@penguinharness/other";
const CHAIN = ["amsp", "a2ui", "penguin-core", "penguin-ui", "penguin-server", "penguin-cli"].map(
  (name) => `@prismshadow/${name}`,
);

/** The registry's two commands. A version is `{ integrity, late }`: `late` questions go unanswered. */
const REGISTRY = `#!/usr/bin/env node
const fs = require("node:fs"), path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const file = path.join(process.env.FIXTURE, "registry.json");
const npm = JSON.parse(fs.readFileSync(file, "utf8"));
const save = () => fs.writeFileSync(file, JSON.stringify(npm));
const args = process.argv.slice(2);
const newer = (a, b) => a.localeCompare(b, "en", { numeric: true }) > 0;
const publish = (name, version, integrity) => {
  const tag = args.includes("--tag") ? args[args.indexOf("--tag") + 1] : "latest";
  const held = (npm.packages[name] ??= { versions: {}, tags: {} });
  held.versions[version] = { integrity, late: /server|computer-use/.test(name) ? 2 : 0 };
  held.tags[tag] = version;
  const unserved = Object.keys(npm.packages).filter((n) =>
    Object.values(npm.packages[n].versions).some((v) => v.late > 0));
  npm.log.push({ name, version, tag, unserved: unserved.filter((n) => n !== name) });
  save();
};
`;
const NPM = `${REGISTRY}
if (args[0] === "publish") {
  const manifest = JSON.parse(execFileSync("tar", ["-xzOf", args[1], "package/package.json"]));
  const highest = Object.keys(npm.packages[manifest.name].versions).find((v) => newer(v, manifest.version));
  if (!args.includes("--tag") && highest) {
    console.error("Cannot implicitly apply the latest tag: " + highest + " is higher");
    process.exit(1);
  }
  const sum = createHash("sha512").update(fs.readFileSync(args[1])).digest("base64");
  publish(manifest.name, manifest.version, "sha512-" + sum);
} else {
  const [, name, version] = /^(@[^@]+)(?:@(.+))?$/.exec(args[1]);
  const held = npm.packages[name];
  const found = version ? held?.versions[version] : held;
  if (found === undefined) process.exit(1);
  if (found.late > 0) {
    found.late -= 1;
    save();
    process.exit(1);
  }
  console.log({ "dist-tags.latest": held.tags.latest, "dist.integrity": found.integrity }[args[2]] ?? version ?? name);
}`;
const PNPM = `${REGISTRY}
publish(args[args.indexOf("--filter") + 1], process.env.FIXTURE_VERSION, "sha512-packed");`;
/** In place of scripts/pack-own-plugins.mjs: a tarball of the plugin's manifest, the same each time. */
const PACK = `import { execFileSync } from "node:child_process";
import fs from "node:fs";
const out = process.argv[process.argv.indexOf("--out") + 1];
fs.mkdirSync(out + "/package", { recursive: true });
fs.copyFileSync("plugins/computer-use/package.json", out + "/package/package.json");
execFileSync("tar", ["--mtime=@0", "--owner=0", "--group=0", "-czf", out + "/plugin.tgz", "-C", out, "package"], { env: { ...process.env, GZIP: "-n" } });
`;

/**
 * A checkout of the release `version`, which carries the plugin at `plugin`; npm has every name,
 * the plugin at the versions and tags given.
 */
function fixture(
  version,
  { plugin = "0.1.6", versions = ["0.1.5"], tags = { latest: "0.1.5" } } = {},
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-npm-"));
  roots.push(root);
  const write = (file, text, mode) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text, { mode });
  };
  for (const file of [
    "lib/own-version-plugins.mjs",
    "check-publishable.mjs",
    "publish-own-plugins.sh",
  ]) {
    write(`scripts/${file}`, fs.readFileSync(path.join(repo, "scripts", file), "utf8"));
  }
  write("scripts/pack-own-plugins.mjs", PACK);
  write("LICENSE", "license");
  write("pnpm-workspace.yaml", "");
  write("packages/web/dist/index.html", "web");
  fs.mkdirSync(path.join(root, "library"));
  const manifest = (dir, value) => write(`${dir}/package.json`, JSON.stringify(value));
  manifest("plugins/computer-use", { name: PLUGIN, version: plugin });
  manifest("plugins/other", { name: OTHER, version });
  for (const name of CHAIN) {
    const dependencies = /server|cli/.test(name) ? { [PLUGIN]: "workspace:*" } : {};
    const dir = `packages/${name.replace(/^@prismshadow\/(penguin-)?/, "")}`;
    manifest(dir, { name, version, dependencies });
  }
  const held = (list, at) => ({
    versions: Object.fromEntries(list.map((v) => [v, { integrity: `sha512-${v}`, late: 0 }])),
    tags: at,
  });
  const packages = { [PLUGIN]: held(versions, tags) };
  for (const name of [OTHER, ...CHAIN]) packages[name] = held(["0.2.23"], { latest: "0.2.23" });
  write("registry.json", JSON.stringify({ packages, log: [] }));
  write("bin/npm", NPM, 0o755);
  write("bin/pnpm", PNPM, 0o755);
  write("bin/sleep", "#!/bin/sh\n", 0o755);
  let runs = 0;

  /** The job's publishing steps, until one fails. */
  const job = ({ candidate = String(version.includes("-")), trusted = "true" } = {}) => {
    const contexts = {
      needs: { "check-release": { result: "success", outputs: { candidate } } },
      vars: { NPM_TRUSTED_PUBLISHING: trusted },
      github: { event_name: "push", ref_name: `v${version}` },
    };
    let output = "";
    for (const step of steps(
      "publish-npm",
      "Every package this publishes already exists on npm",
      contexts,
    )) {
      const { status, stdout, stderr } = spawnSync("bash", ["-eo", "pipefail", "-c", step.run], {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${root}/bin:${process.env.PATH}`,
          RUNNER_TEMP: path.join(root, `temp-${runs++}`),
          FIXTURE: root,
          FIXTURE_VERSION: version,
          ...step.env,
        },
      });
      output += stdout + stderr;
      if (status !== 0) return { stoppedAt: step.name, output };
    }
    return { stoppedAt: null, output };
  };
  const npm = () => JSON.parse(fs.readFileSync(path.join(root, "registry.json"), "utf8"));
  return {
    job,
    published: () => npm().log,
    tagsOf: (name) => npm().packages[name].tags,
  };
}

/** What a whole run publishes. npm still works on the server while nothing but the CLI is left. */
const wholeRun = (version, tag, plugin = "0.1.6") =>
  [[PLUGIN, plugin], ...[OTHER, ...CHAIN].map((name) => [name, version])].map(([name, v]) => ({
    name,
    version: v,
    tag,
    unserved: [],
  }));

it("publishes a candidate under rc alone, each package once what it needs is served", () => {
  const { job, published, tagsOf } = fixture("0.3.0-rc.1");
  const { stoppedAt, output } = job();
  assert.equal(stoppedAt, null, output);
  assert.deepEqual(published(), wholeRun("0.3.0-rc.1", "rc"));
  assert.deepEqual(tagsOf(PLUGIN), { latest: "0.1.5", rc: "0.1.6" });
  assert.deepEqual(tagsOf("@prismshadow/penguin-cli"), { latest: "0.2.23", rc: "0.3.0-rc.1" });
});

it("publishes a release under latest, and nothing twice when the job runs again", () => {
  const { job, published } = fixture("0.3.0");
  assert.equal(job().stoppedAt, null);
  assert.deepEqual(published(), wholeRun("0.3.0", "latest"));
  const { stoppedAt, output } = job();
  assert.equal(stoppedAt, null, output);
  assert.deepEqual(published(), wholeRun("0.3.0", "latest"));
  assert.doesNotMatch(output, /::warning::/);
});

it("publishes nothing when the tag's kind was decided otherwise or not at all", () => {
  for (const [version, candidate] of [
    ["0.3.0-rc.1", "false"],
    ["0.3.0-rc.1", ""],
    ["0.3.0", "true"],
    ["0.3.0", ""],
  ]) {
    const { job, published } = fixture(version);
    assert.notEqual(job({ candidate }).stoppedAt, null, `${version} as '${candidate}'`);
    assert.deepEqual(published(), []);
  }
});

it("publishes nothing when it may not publish the plugin and npm lacks it", () => {
  const { job, published } = fixture("0.3.0");
  const { stoppedAt, output } = job({ trusted: "" });
  assert.notEqual(stoppedAt, null);
  assert.match(output, new RegExp(`${PLUGIN}@0\\.1\\.6, needed by .*penguin-cli`));
  assert.deepEqual(published(), []);
});

it("says when npm holds the plugin's version with other bytes, and publishes the rest", () => {
  const { job, published } = fixture("0.3.0", {
    versions: ["0.1.5", "0.1.6"],
    tags: { latest: "0.1.6" },
  });
  const { stoppedAt, output } = job();
  assert.equal(stoppedAt, null, output);
  assert.match(output, /::warning::.*the plugin changed without its version moving/);
  assert.deepEqual(published(), wholeRun("0.3.0", "latest").slice(1));
});

it("names the command that moves latest forward, and none that moves it back", () => {
  const versions = ["0.1.5", "0.1.6"];
  const move = /npm dist-tag add (\S+) latest/;
  const release = fixture("0.3.0", { versions, tags: { latest: "0.1.5", rc: "0.1.6" } });
  assert.equal(move.exec(release.job().output)?.[1], `${PLUGIN}@0.1.6`);

  const older = fixture("0.2.24", { plugin: "0.1.5", versions, tags: { latest: "0.1.6" } });
  const { stoppedAt, output } = older.job();
  assert.equal(stoppedAt, null, output);
  assert.doesNotMatch(output, move);
});

it("publishes a hotfix whose plugin is below a candidate's, but not one below latest", () => {
  const versions = ["0.1.6", "0.2.0"];
  const hotfix = fixture("0.2.24", {
    plugin: "0.1.7",
    versions,
    tags: { latest: "0.1.6", rc: "0.2.0" },
  });
  const { stoppedAt, output } = hotfix.job();
  assert.equal(stoppedAt, null, output);
  assert.deepEqual(hotfix.published(), wholeRun("0.2.24", "latest", "0.1.7"));
  assert.deepEqual(hotfix.tagsOf(PLUGIN), { latest: "0.1.7", rc: "0.2.0" });

  const back = fixture("0.2.24", { plugin: "0.1.7", versions, tags: { latest: "0.2.0" } });
  assert.notEqual(back.job().stoppedAt, null);
  assert.deepEqual(back.tagsOf(PLUGIN), { latest: "0.2.0" });
});
