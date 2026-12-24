#!/usr/bin/env node
/**
 * A published package may not depend on one that is never published.
 *
 * `pnpm publish` rewrites every `workspace:*` dependency to that dependency's current version, so
 * a `dependencies` entry naming a `"private": true` workspace package ships as a dependency on a
 * version npm has never seen: `npm install` of the published package then fails with E404. A
 * bundled dependency (tsup `noExternal`) is not needed at runtime at all and belongs in
 * `devDependencies` — bundling is a build-time input, and `devDependencies` are not rewritten
 * into the published manifest.
 *
 * This is the shape that broke the 0.2.12 release: `packages/server` took `@prismshadow/penguin-hmr`
 * — private, and bundled — as a runtime dependency.
 *
 * A workspace package named by a range (`workspace:>=0.2.0`, which a plugin with its own version
 * must use: scripts/pack-own-plugins.mjs) needs an override to `workspace:*` in
 * pnpm-workspace.yaml: pnpm holds a pre-release outside every such range, so on a release
 * candidate's branch, where every version is `0.3.0-rc.1`, nothing would install.
 *
 * With `--registry`, it additionally asks npm which of the packages a release publishes do not
 * exist there yet. That is not a defect — a new plugin has to be new once — but it is the one
 * thing the release cannot do on its own: npm's trusted publishing is configured per package, a
 * name that does not exist has no configuration, and the OIDC token exchange 404s. The release
 * job carries no fallback credential, so the first publish of a new name needs a human. Finding
 * that out from a warning on a pull request costs nothing; finding it out from the release run
 * costs a version number, which is what 0.2.13 cost.
 *
 * `--strict` turns that warning into a failure. CI warns, because adding a package is
 * legitimate and blocking every such pull request would be the wrong trade; the release
 * pre-flight fails, because the release genuinely cannot publish a name npm has never seen
 * and finding out mid-loop costs a version number.
 *
 * `--needs` asks npm for the plugins that carry their own version, at the exact version the
 * published packages name (`workspace:*`). The release's npm chain does not publish them, so it
 * runs this once their own step has, and before it publishes anything that asks for them.
 *
 * Usage: node scripts/check-publishable.mjs [--registry [--strict]] [--needs]
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { OWN_VERSION } from "./lib/own-version-plugins.mjs";

const root = path.resolve(import.meta.dirname, "..");
const read = (file) => JSON.parse(readFileSync(file, "utf8"));

/**
 * Every workspace package under `packages/`, `plugins/` and `library/`, by npm name. All three,
 * because the dependency runs across them: `penguin-core` depends on the Agent plugins, so a
 * plugin marked private would ship core naming a version npm does not have; and the `library/`
 * packages are private by rule, so a published package (a plugin's CLI module included) that
 * lists one as a runtime dependency instead of bundling it would 404 on install. Names and
 * private flags are read from each manifest, never assumed from the directory.
 */
const workspace = new Map();
for (const group of ["packages", "plugins", "library"]) {
  for (const dir of readdirSync(path.join(root, group))) {
    const manifest = path.join(root, group, dir, "package.json");
    try {
      const pkg = read(manifest);
      if (pkg.name) workspace.set(pkg.name, { manifest, private: pkg.private === true });
    } catch {
      // Not a package directory.
    }
  }
}

const problems = [];
for (const [name, { manifest, private: isPrivate }] of workspace) {
  if (isPrivate) continue;
  const pkg = read(manifest);
  for (const [dep, range] of Object.entries(pkg.dependencies ?? {})) {
    const target = workspace.get(dep);
    if (target?.private) {
      problems.push(
        `${name} (published) depends on ${dep} (private) as "${range}" — move it to devDependencies, ` +
          `or publish ${dep}. As written, the published manifest names a version npm does not have.`,
      );
    }
  }
}

const overrides = readFileSync(path.join(root, "pnpm-workspace.yaml"), "utf8");
for (const [name, { manifest }] of workspace) {
  const pkg = read(manifest);
  for (const field of ["dependencies", "devDependencies", "optionalDependencies"]) {
    for (const [dep, range] of Object.entries(pkg[field] ?? {})) {
      if (!range.startsWith("workspace:") || /^workspace:[*^~]$/.test(range)) continue;
      if (overrides.includes(`"${name}>${dep}": "workspace:*"`)) continue;
      problems.push(
        `${name} names ${dep} as "${range}", which no release candidate's version satisfies — add ` +
          `"${name}>${dep}": "workspace:*" to the overrides in pnpm-workspace.yaml.`,
      );
    }
  }
}

if (problems.length > 0) {
  console.error(`publishable packages: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
const publishable = [...workspace.values()].filter((p) => !p.private).length;
console.log(
  `publishable packages: ${publishable} publishable, none depends on a private workspace package`,
);

/** What npm answers about a field of a package, or "" for one it does not serve. */
const onNpm = (spec, field) => {
  try {
    return execFileSync("npm", ["view", spec, field], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
};

if (process.argv.includes("--needs")) {
  const needed = new Map();
  for (const [name, { manifest, private: isPrivate }] of workspace) {
    if (isPrivate) continue;
    const pkg = read(manifest);
    for (const [dep, range] of Object.entries({
      ...pkg.dependencies,
      ...pkg.optionalDependencies,
    })) {
      if (!OWN_VERSION.has(dep) || range !== "workspace:*") continue;
      const spec = `${dep}@${read(workspace.get(dep).manifest).version}`;
      needed.set(spec, [...(needed.get(spec) ?? []), name]);
    }
  }
  const absent = [...needed].filter(([spec]) => onNpm(spec, "version") === "");
  if (absent.length > 0) {
    console.error("npm does not serve what the packages to publish ask for:");
    for (const [spec, by] of absent) console.error(`  ${spec}, needed by ${by.join(" and ")}`);
    console.error(
      "Publish it first (scripts/publish-own-plugins.sh, or by hand from the tarball of " +
        "scripts/pack-own-plugins.mjs), then re-run.",
    );
    process.exit(1);
  }
  console.log(`registry: serves ${[...needed.keys()].join(", ") || "all"}, as the packages ask`);
}

if (!process.argv.includes("--registry")) process.exit(0);

// Everything the release's npm chain publishes: every non-private package above. The release
// loops `plugins/*/` and skips the private ones by the same flag. A plugin that carries its own
// version (scripts/lib/own-version-plugins.mjs) is not in the chain: its own job publishes the
// tarball the Release carries, and only once trusted publishing is set up for it, so a name npm
// has not seen yet is reported here but fails nothing.
const names = [...workspace.entries()]
  .filter(([name, p]) => !p.private && !OWN_VERSION.has(name))
  .map(([name]) => name)
  .sort();
const unseen = (name) => onNpm(name, "name") === "";
const ownUnseen = [...OWN_VERSION.keys()].filter(unseen);
if (ownUnseen.length > 0) {
  console.log(
    `own-version plugins not on npm yet (a first publish by hand, then trusted publishing and ` +
      `the NPM_TRUSTED_PUBLISHING variable, before a release publishes them): ${ownUnseen.join(", ")}`,
  );
}

const missing = names.filter(unseen);

if (missing.length > 0) {
  const list = missing.join(", ");
  const strict = process.argv.includes("--strict");
  const say = strict ? console.error : console.log;
  say(
    `${strict ? "" : "::warning::"}${missing.length} package(s) have never been published: ${list}. ` +
      `npm trusted publishing is configured per package, so the release's OIDC exchange cannot ` +
      `create a name that does not exist yet and will fail on the first one it reaches. ` +
      `Publish each once by hand (or give it a trusted publisher) BEFORE tagging.`,
  );
  say(`first publish needed: ${list}`);
  if (strict) {
    console.error(
      "Publish each once by hand with credentials that may create it, then re-run. The release " +
        "cannot do this itself.",
    );
    process.exit(1);
  }
} else {
  console.log(`registry: all ${names.length} published names already exist`);
}
