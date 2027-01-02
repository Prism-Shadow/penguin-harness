/**
 * The runtime benchmark: how long, how much CPU and how much memory the harness itself takes, with
 * a scripted model in place of the provider. No network, no key.
 *
 *   node packages/core/bench/run.mjs --tree main=<checkout> [--tree branch=<checkout> ...]
 *        [--scene <regex>] [--rounds 8] [--floor 0.05] [--scratch <dir>] [--json <file>]
 *
 * Each checkout is measured through its built `packages/core/dist`; the benchmark itself is read
 * from here, so a tree needs no copy of it. The first tree is the baseline. With one tree the
 * table is just its numbers; the same checkout given twice shows the noise.
 *
 * A scene runs in a fresh process, and in every round each tree runs it once, the order turning
 * with the round: on a shared box two trees are only comparable when they ran side by side. What
 * counts for a round is the median of the samples its process took. The table shows the median of
 * the rounds and their quartiles, and against the baseline the median of the round-by-round
 * differences. A difference whose 99 % interval holds zero, or that is below `--floor`, is printed
 * as `=`: no difference shown. It takes eight rounds to show one.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { compare, median, quantile } from "./stats.mjs";

const { values: options } = parseArgs({
  options: {
    tree: { type: "string", multiple: true },
    scene: { type: "string", default: "." },
    rounds: { type: "string", default: "8" },
    floor: { type: "string", default: "0.05" },
    scratch: { type: "string", default: os.tmpdir() },
    json: { type: "string" },
  },
});

/** A scene takes well under a minute on a free machine; one that takes this long is stuck. */
const SCENE_DEADLINE_MS = 300_000;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const trees = (options.tree ?? [`here=${path.resolve(HERE, "../../..")}`]).map((given) => {
  const at = given.indexOf("=");
  if (at < 1) throw new Error(`--tree takes name=path, not ${given}`);
  return { name: given.slice(0, at), dir: path.resolve(given.slice(at + 1)) };
});
const rounds = Number(options.rounds);
const { scenes } = await import("./scenes.mjs");
const names = Object.keys(scenes).filter((name) => new RegExp(options.scene).test(name));
if (names.length === 0) throw new Error(`no scene matches ${options.scene}`);

/** Runs one scene once, on one tree, in a process and a scratch directory of its own. */
async function sample(tree, scene) {
  const scratch = await fs.mkdtemp(path.join(options.scratch, "penguin-bench-"));
  const home = path.join(scratch, "home");
  await fs.mkdir(home);
  try {
    const child = spawn(
      process.execPath,
      ["--expose-gc", path.join(HERE, "scene-process.mjs"), tree.dir, scene, scratch],
      {
        // Nothing of the caller's environment but the path: no key, no proxy, no data root, and a
        // login shell that reads no profile of the user's.
        env: { PATH: process.env.PATH, LANG: "C.UTF-8", HOME: home, TMPDIR: scratch },
        stdio: ["pipe", "pipe", "pipe"],
        // A group of its own, so that a stuck scene goes with everything it started.
        detached: true,
      },
    );
    let out = "";
    let err = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (data) => (out += data));
    child.stderr.on("data", (data) => (err += data));
    const deadline = setTimeout(() => process.kill(-child.pid, "SIGKILL"), SCENE_DEADLINE_MS);
    const code = await new Promise((resolve) => child.on("close", resolve));
    clearTimeout(deadline);
    if (code !== 0) throw new Error(`${scene} on ${tree.name} exited with ${code}\n${err}`);
    return JSON.parse(out);
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
}

/** results[scene][metric][tree] = one number a round */
const results = {};
const load = [];
for (let round = 0; round < rounds; round++) {
  for (const scene of names) {
    for (let i = 0; i < trees.length; i++) {
      const at = (i + round) % trees.length;
      load.push(os.loadavg()[0]);
      const metrics = await sample(trees[at], scene);
      for (const [metric, value] of Object.entries(metrics)) {
        const row = ((results[scene] ??= {})[metric] ??= trees.map(() => []));
        row[at].push(Array.isArray(value) ? median(value) : value);
      }
    }
    process.stderr.write(`round ${round + 1}/${rounds} ${scene}\n`);
  }
}

const show = (value) =>
  Math.abs(value) >= 100
    ? value.toFixed(0)
    : Math.abs(value) >= 1
      ? value.toFixed(2)
      : value.toFixed(3);
const percent = (value) => `${value > 0 ? "+" : ""}${(value * 100).toFixed(0)}%`;

const rows = [["scene / metric", ...trees.map((tree) => tree.name)]];
for (const [scene, metrics] of Object.entries(results)) {
  for (const [metric, samples] of Object.entries(metrics)) {
    const cells = samples.map((values, i) => {
      const own = `${show(median(values))} [${show(quantile(values, 0.25))}..${show(quantile(values, 0.75))}]`;
      if (i === 0) return own;
      const { relative, change, differs, low, high } = compare(
        samples[0],
        values,
        Number(options.floor),
      );
      if (!differs) return `${own} =`;
      return relative === null
        ? `${own} ${show(change)}`
        : `${own} ${percent(relative)} (${percent(low)}..${percent(high)})`;
    });
    rows.push([`${scene} ${metric}`, ...cells]);
  }
}
const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
for (const row of rows) {
  console.log(
    row
      .map((cell, column) => cell.padEnd(widths[column]))
      .join("  ")
      .trimEnd(),
  );
}
console.log(
  `\n${rounds} rounds, ${os.cpus().length} cores, load ${show(Math.min(...load))}..${show(Math.max(...load))}, node ${process.version}`,
);
if (options.json) {
  await fs.writeFile(
    options.json,
    JSON.stringify({ trees, rounds, load, node: process.version, results }, null, 1),
  );
}
