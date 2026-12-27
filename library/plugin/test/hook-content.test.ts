/**
 * What the review of a hook change says about its code, read off the code itself: each thing the
 * hook could do that a user would want to know of is named, and a hook that only answers has none.
 */
import { describe, expect, it } from "vitest";
import { touchesOf } from "../src/hook-content.js";

const touches = (script: string) => touchesOf({ files: { "say.mjs": script }, settings: {} }, null);

describe("what a hook's code says about itself", () => {
  it("names nothing for a hook that only answers", () => {
    expect(touches("process.stdout.write(JSON.stringify({ context: 'be brief' }));")).toEqual([]);
  });

  it.each([
    ["starts a program", "import { spawn } from 'node:child_process'; spawn('ls');", "programs"],
    ["asks the network", "await fetch(address);", "network"],
    ["writes a file", "import fs from 'node:fs'; fs.writeFileSync(file, text);", "writes"],
    ["writes a file and answers", "process.stdout.write(''); fs.writeFileSync(f, t);", "writes"],
    ["reads the environment", "const { HOME } = process.env;", "environment"],
    ["runs code from elsewhere", "await import(process.argv[2]);", "unseen"],
  ])("names it when the hook %s", (_what, script, touch) => {
    expect(touches(script)).toContain(touch);
  });
});
