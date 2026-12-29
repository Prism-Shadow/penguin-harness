/**
 * The order of an Agent's apps in the App Center (`agentShortcuts`).
 *
 * Given an Agent whose apps' titles differ in a number,
 * When the App Center lists them,
 * Then they come as a reader counts them: 2 before 10.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { agentShortcuts } from "../src/app-center.js";

let base = "";
afterEach(() => fs.rm(base, { recursive: true, force: true }));

it("lists an Agent's apps with the numbers in their titles in counting order", async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), "app-center-order-"));
  for (const title of ["Report 10", "Report 2", "Report 1", "Notes"]) {
    const dir = path.join(base, title.toLowerCase().replace(" ", "-"));
    await fs.mkdir(dir);
    await fs.writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "app",
        version: "1.0.0",
        penguin: { appCenter: { show: true, title } },
      }),
    );
  }

  const listed = await agentShortcuts("p", { agentId: "a", agentName: "A" }, base, () => false);

  expect(listed.map((app) => app.title)).toEqual(["Notes", "Report 1", "Report 2", "Report 10"]);
});
