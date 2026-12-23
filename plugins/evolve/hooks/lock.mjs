// One process at a time may take a run a step further. The hook does it when a turn of the main
// Agent ends, and so does every subagent that waits for its next job, each in a process of its own.
import fs from "node:fs";
import path from "node:path";
import { readText } from "./files.mjs";

/** A step takes well under a second; a lock this old was left behind by a process that died. */
const LEFT_BEHIND_MS = 30_000;
const PAUSE_MS = 25;

const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, PAUSE_MS);

/** Waits for the run of a conversation and returns how to give it back; exiting gives it back, too. */
export function enter(scratchpad) {
  const file = path.join(scratchpad, "EVOLVE.lock");
  const mine = `${process.pid}-${Date.now()}`;
  fs.mkdirSync(scratchpad, { recursive: true });
  for (;;) {
    try {
      fs.writeFileSync(file, mine, { flag: "wx" });
      break;
    } catch (err) {
      // Windows answers EPERM while another process is just taking the file away.
      if (err.code !== "EEXIST" && err.code !== "EPERM") throw err;
    }
    const age = Date.now() - (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (age > LEFT_BEHIND_MS) fs.rmSync(file, { force: true });
    else pause();
  }
  const leave = () => {
    process.off("exit", leave);
    if (readText(file) === mine) fs.rmSync(file, { force: true });
  };
  process.on("exit", leave);
  return leave;
}
