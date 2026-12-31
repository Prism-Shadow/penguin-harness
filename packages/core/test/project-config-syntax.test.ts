/**
 * A `.project_config.toml` that is not TOML (state/project-config.ts).
 *
 * - Given a syntax error, the load says which file, line and column, and why, and leaves out the
 *   lines the parser prints around the place: they may hold an API key.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { loadProjectConfig, ProjectConfigSyntaxError, projectConfigPath } from "../src/index.js";

let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-config-syntax-"));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

it("names the file and the place, and never the key beside it", async () => {
  const file = projectConfigPath(root, "p1");
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, '[providers.anthropic]\napi_key = "sk-ant-secret" oops\n');

  const err: unknown = await loadProjectConfig(root, "p1").catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ProjectConfigSyntaxError);
  expect(err).toMatchObject({ file, line: 2, column: expect.any(Number) });
  const { message } = err as Error;
  expect(message).toContain(`${file} is not valid TOML: line 2`);
  expect(message).not.toContain("sk-ant-secret");
});
