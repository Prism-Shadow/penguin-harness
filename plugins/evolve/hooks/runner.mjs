// Runs a version of a program on many cases, a few at a time, for exam.mjs: a hook waits for its
// answer and has no other way to do that. stdin: { dir, jobs: [{ program, file, args, folder, stdin,
// files }] }; stdout: a list of what came of each job.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { listFiles, removeFolder } from "./files.mjs";

const AT_ONCE = 6;
const RUN_MS = 10_000;
const SHOWN = 1500;
/** So much is copied for every case, so that no case finds what another one has left behind. */
const [FILES, BYTES] = [200, 4 * 1024 * 1024];

const { dir, jobs } = JSON.parse(fs.readFileSync(0, "utf8"));
const before = listFiles(dir);
const sizes = before.map((f) => fs.lstatSync(path.join(dir, f)).size);
const small = before.length <= FILES && sizes.reduce((a, b) => a + b, 0) <= BYTES;
const place = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-evolve-"));

/** What a program wrote into files is a part of what it says. */
const written = (at, files) =>
  listFiles(at)
    .filter((f) => !/__pycache__|\.pyc$/.test(f) && !(f in files))
    .flatMap((f) => {
      const now = fs.readFileSync(path.join(at, f), "utf8");
      const same = before.includes(f) && fs.readFileSync(path.join(dir, f), "utf8") === now;
      return same ? [] : [`\n[${f}]\n${now}`];
    })
    .join("");

function outputOf({ program, file, args, folder, stdin, files = {} }, i) {
  const at = small ? path.join(place, String(i)) : dir;
  if (small) fs.cpSync(dir, at, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(at, folder, name)), { recursive: true });
    fs.writeFileSync(path.join(at, folder, name), content);
  }
  const start = path.join(at, file);
  return new Promise((done) => {
    const child = spawn(program ?? start, program ? [start, ...args] : args, {
      cwd: path.join(at, folder),
      stdio: "pipe",
    });
    let [out, err, late] = ["", "", ""];
    const timer = setTimeout(() => {
      late = "\n(stopped after 10 seconds)";
      child.kill("SIGKILL");
    }, RUN_MS);
    child.stdout.setEncoding("utf8").on("data", (d) => (out += d));
    child.stderr.setEncoding("utf8").on("data", (d) => (err += d));
    // A program that ends before it has read everything is no failure of ours.
    child.stdin.on("error", () => {});
    child.stdin.end(stdin.endsWith("\n") ? stdin : `${stdin}\n`);
    const end = (code) => {
      clearTimeout(timer);
      const said = `${out}${small ? written(at, files) : ""}${code ? `\n${err.slice(-300)}` : ""}`;
      if (small) removeFolder(at);
      done(`${said.trim().slice(0, SHOWN) || "(nothing was printed)"}${late}`);
    };
    child.on("error", (error) => end(1, (err += error.message)));
    child.on("close", end);
  });
}

const outs = [];
let next = 0;
const take = async () => {
  while (next < jobs.length) {
    const i = next++;
    outs[i] = await outputOf(jobs[i], i);
  }
};
await Promise.all(Array.from({ length: AT_ONCE }, take));
removeFolder(place);
process.stdout.write(JSON.stringify(outs));
