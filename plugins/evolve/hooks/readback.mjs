// Whoever scores an answer fills in a sheet of verdicts and reasons, and sometimes sets a verdict
// against his own reason: "it says 60,000", which is right, and `false`. The script cannot tell
// who is right, but it can show him each verdict beside its reason once before it takes the sheet.
import fs from "node:fs";
import path from "node:path";
import { writeJson } from "./files.mjs";

export const READBACK = "read-back.json";

const lines = (rows, holds) =>
  rows.filter((r) => r.holds === holds).map((r) => `   - ${r.id}: ${r.why}`);

/** What to show him, or null when he has seen it: `rows` of `{ id, holds, why }`. */
export function readBack(dir, rows) {
  const file = path.join(dir, READBACK);
  if (rows.length === 0 || fs.existsSync(file)) return null;
  writeJson(file, { at: new Date().toISOString() });
  return [
    [
      "The sheet is complete. Read your verdicts back once, each beside the reason you gave; where the reason says the opposite of the verdict, correct the sheet. Change nothing else, then run the same command again.",
      "You say these do NOT hold:",
      ...lines(rows, false),
      "You say these hold:",
      ...lines(rows, true),
    ].join("\n"),
  ];
}
