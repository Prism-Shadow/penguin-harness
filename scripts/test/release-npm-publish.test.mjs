/**
 * What release.yml's npm job publishes, in which order and under which dist-tag: its own steps, cut
 * out of the workflow and run in a small workspace whose `npm` and `pnpm` publish to a registry
 * that is a file.
 * - a candidate publishes everything under `rc`, and `latest` stays where it was;
 * - a release publishes everything under `latest`;
 * - a version whose dist-tag was decided otherwise, or not at all, publishes nothing;
 * - the plugin with its own version is on npm before the packages that ask for it, and the CLI
 *   goes out once npm serves the server;
 * - run again, it publishes nothing twice, and a release whose plugin a candidate already published
 *   says that npm's `latest` of it has to be moved;
 * - where the plugin's version is not on npm, `--needs` stops the job.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const workflow = fs.readFileSync(path.join(repo, ".github/workflows/release.yml"), "utf8");
const roots = [];
after(() => roots.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

/** The `run` block of the workflow step with this name, as Actions hands it to bash. */
function step(name, tag) {
  const [, rest] = workflow.split(`      - name: ${name}\n`);
  assert.ok(rest, `release.yml has no step named ${name}`);
  const body = /^ {8}run: \|\n((?: {10}.*\n|\n)+)/m.exec(rest.split(/^ {6}- |^ {2}\S/m)[0]);
  return body[1].replace(/^ {10}/gm, "").replace(/\$\{\{[^}]*\}\}/g, tag);
}

const PLUGIN = "@penguinharness/computer-use";
const CHAIN = ["amsp", "a2ui", "penguin-core", "penguin-ui", "penguin-server", "penguin-cli"].map(
  (name) => `@prismshadow/${name}`,
);

/** A workspace at `version`, and a registry that serves what `onNpm` lists. */
function fixture(version, onNpm = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-npm-"));
  roots.push(root);
  const write = (file, text, mode) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text, { mode });
  };
  for (const file of ["lib/own-version-plugins.mjs", "check-publishable.mjs"]) {
    write(`scripts/${file}`, fs.readFileSync(path.join(repo, "scripts", file), "utf8"));
  }
  write("LICENSE", "license");
  write("pnpm-workspace.yaml", "");
  write("packages/web/dist/index.html", "web");
  fs.mkdirSync(path.join(root, "library"));
  const plugin = { name: PLUGIN, version: "0.1.6" };
  write("plugins/computer-use/package.json", JSON.stringify(plugin));
  write("plugins/other/package.json", JSON.stringify({ name: "@penguinharness/other", version }));
  for (const name of CHAIN) {
    const dependencies = /server|cli/.test(name) ? { [PLUGIN]: "workspace:*" } : {};
    const manifest = JSON.stringify({ name, version, dependencies });
    write(`packages/${name.replace(/^@prismshadow\/(penguin-)?/, "")}/package.json`, manifest);
  }
  write("registry.json", JSON.stringify({ [PLUGIN]: { "0.1.5": "sha512-old" }, ...onNpm }));
  write("tags.json", JSON.stringify({ [PLUGIN]: { latest: "0.1.5" } }));
  // A published server is served only after npm was asked for it twice more.
  const registry = `
const fs = require("node:fs");
const at = (file) => ${JSON.stringify(root)} + "/" + file;
const load = (file) => JSON.parse(fs.readFileSync(at(file), "utf8"));
const save = (file, value) => fs.writeFileSync(at(file), JSON.stringify(value));
const args = process.argv.slice(2);
const publish = (name, version, integrity) => {
  const versions = load("registry.json"), tags = load("tags.json");
  const tag = args.includes("--tag") ? args[args.indexOf("--tag") + 1] : "latest";
  versions[name] = { ...versions[name], [version]: name.endsWith("server") ? "after 2" : integrity };
  tags[name] = { ...tags[name], [tag]: version };
  save("registry.json", versions);
  save("tags.json", tags);
  const waiting = Object.values(versions).some((v) => String(Object.values(v)).includes("after"));
  fs.appendFileSync(at("log"), [name, version, tag, waiting ? "server not served" : ""].join(" ").trim() + "\\n");
};`;
  write(
    "bin/npm",
    `#!/usr/bin/env node${registry}
if (args[0] === "publish") {
  const packed = JSON.parse(fs.readFileSync(args[1] + ".json", "utf8"));
  publish(packed.name, packed.version, packed.integrity);
} else {
  const [, name, version] = /^(@[^@]+)(?:@(.+))?$/.exec(args[1]);
  const versions = load("registry.json");
  const held = versions[name];
  if (held === undefined || (version && !(version in held))) process.exit(1);
  if (args[2] === "dist-tags.latest") console.log(load("tags.json")[name].latest);
  else if (version && held[version].startsWith("after")) {
    const left = Number(held[version].slice(6));
    held[version] = left > 1 ? "after " + (left - 1) : "sha512-served";
    save("registry.json", versions);
    process.exit(1);
  } else console.log(version ? held[version] : name);
}`,
    0o755,
  );
  write(
    "bin/pnpm",
    `#!/usr/bin/env node${registry}
publish(args[args.indexOf("--filter") + 1], ${JSON.stringify(version)}, "sha512-packed");`,
    0o755,
  );
  write("bin/sleep", "#!/bin/sh\n", 0o755);
  const bash = (command, env = {}) => {
    const result = spawnSync("bash", ["-eo", "pipefail", "-c", command], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PATH: `${root}/bin:${process.env.PATH}`, ...env },
    });
    return { status: result.status, output: result.stdout + result.stderr };
  };
  const publishPlugins = (distTag) => {
    write("own/package/package.json", JSON.stringify(plugin));
    const packed = bash(
      "tar -czf own/plugin.tgz -C own package && openssl dgst -sha512 -binary own/plugin.tgz | base64 -w0",
    );
    const integrity = `sha512-${packed.output}`;
    write("own/plugin.tgz.json", JSON.stringify({ ...plugin, integrity }));
    return bash(
      `bash ${JSON.stringify(path.join(repo, "scripts/publish-own-plugins.sh"))} own ${distTag}`,
    );
  };
  const log = () =>
    fs.existsSync(path.join(root, "log"))
      ? fs.readFileSync(path.join(root, "log"), "utf8").trim().split("\n")
      : [];
  const latest = (name) =>
    JSON.parse(fs.readFileSync(path.join(root, "tags.json"), "utf8"))[name]?.latest;
  return { bash, publishPlugins, log, latest };
}

const agree = (tag, candidate) => [
  "The version is what check-release took it for",
  { TAG: tag, CANDIDATE: candidate },
];

it("publishes a candidate under rc alone, the plugin first and the CLI once the server is served", () => {
  const { bash, publishPlugins, log, latest } = fixture("0.3.0-rc.1");
  const plugins = publishPlugins("rc");
  assert.equal(plugins.status, 0, plugins.output);
  assert.equal(bash("node scripts/check-publishable.mjs --needs").status, 0);
  const chain = bash(step("Publish to npm", "v0.3.0-rc.1"));
  assert.equal(chain.status, 0, chain.output);

  assert.deepEqual(log(), [
    `${PLUGIN} 0.1.6 rc`,
    "@penguinharness/other 0.3.0-rc.1 rc",
    ...CHAIN.map(
      (name) => `${name} 0.3.0-rc.1 rc${name.endsWith("server") ? " server not served" : ""}`,
    ),
  ]);
  assert.equal(latest(PLUGIN), "0.1.5");
  assert.equal(latest("@prismshadow/penguin-cli"), undefined);
});

it("publishes a release under latest, and nothing twice", () => {
  const { bash, publishPlugins, log, latest } = fixture("0.3.0");
  assert.equal(publishPlugins("latest").status, 0);
  const chain = step("Publish to npm", "v0.3.0");
  assert.equal(bash(chain).status, 0);
  const once = log();
  assert.equal(once.length, CHAIN.length + 2);
  for (const name of [PLUGIN, "@prismshadow/penguin-cli"]) {
    assert.equal(latest(name), name === PLUGIN ? "0.1.6" : "0.3.0");
  }

  assert.equal(publishPlugins("latest").status, 0);
  assert.equal(bash(chain).status, 0);
  assert.deepEqual(log(), once);
});

it("names the tag to move when a candidate published the plugin a release carries", () => {
  const { publishPlugins, log } = fixture("0.3.0");
  publishPlugins("rc");
  const { status, output } = publishPlugins("latest");
  assert.equal(status, 0, output);
  assert.equal(log().length, 1);
  assert.match(output, new RegExp(`npm dist-tag add ${PLUGIN}@0\\.1\\.6 latest`));
});

it("publishes nothing when the version and the decision on it differ or there is none", () => {
  const { bash } = fixture("0.3.0");
  const status = (tag, candidate) => {
    const [name, env] = agree(tag, candidate);
    return bash(step(name, tag), env).status;
  };
  assert.equal(status("v0.3.0-rc.1", "true"), 0);
  assert.equal(status("v0.3.0", "false"), 0);
  for (const [tag, candidate] of [
    ["v0.3.0-rc.1", "false"],
    ["v0.3.0-rc.1", ""],
    ["v0.3.0", "true"],
    ["v0.3.0", ""],
  ]) {
    assert.equal(status(tag, candidate), 1, `${tag} as ${candidate}`);
  }
});

it("refuses to publish the plugins without a dist-tag", () => {
  const { publishPlugins, log } = fixture("0.3.0-rc.1");
  assert.notEqual(publishPlugins('""').status, 0);
  assert.deepEqual(log(), []);
});

it("stops before the chain when npm lacks the exact version the packages ask for", () => {
  const { bash } = fixture("0.3.0-rc.1");
  const { status, output } = bash("node scripts/check-publishable.mjs --needs");
  assert.equal(status, 1);
  assert.match(output, new RegExp(`${PLUGIN}@0\\.1\\.6, needed by .*penguin-cli`));
});
