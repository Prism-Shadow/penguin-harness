// Shared by the three hooks. Plain Node, builtins only: these files are installed as they are into
// an Agent's agent_state/hooks/multi-session/ and run wherever the harness runs.
//
// The files they read are the server module's (src/server/records.ts), in the scratchpad of the
// Session each is about; turn.json is the hooks' own.
import fs from "node:fs";
import path from "node:path";

export const readInput = () => {
  try {
    return JSON.parse(fs.readFileSync(0, "utf8")) ?? {};
  } catch {
    return {};
  }
};

export function readJson(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    return value !== null && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value)}\n`);
  fs.renameSync(tmp, file);
}

export const recordOf = (scratchpad, name) => path.join(scratchpad, "multi-session", name);

export const emit = (answer) => process.stdout.write(`${JSON.stringify(answer)}\n`);
