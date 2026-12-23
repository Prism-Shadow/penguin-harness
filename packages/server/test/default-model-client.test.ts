/**
 * When a server loads a provider's client. MMSP loads one, and the SDK it brings, when a client of
 * its type is first built; the server builds the default model's once it answers
 * (library/project/src/default-model-client.ts), so neither the start nor the first message waits.
 *
 * - Given a default Project whose default model speaks the OpenAI protocol, when a server has
 *   started and nobody has sent it anything, then it has loaded OpenAI's SDK, after it announced
 *   its port, and no other provider's.
 *
 * The built server in a process of its own, with a hook that notes each provider's SDK as it loads
 * (under tsx, a `require` inside a package does not pass the hook).
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DEFAULT_PROJECT_ID, saveProjectConfig } from "@prismshadow/penguin-core";
import { expect, it, vi } from "vitest";
import { makeTempRoot } from "./helpers.js";

const entry = fileURLToPath(new URL("../dist/index.js", import.meta.url));

/** Writes one line per provider SDK: its name, and whether the port was announced by then. */
const RECORDER = `
import { registerHooks } from "node:module";
import fs from "node:fs";
const seen = new Set();
registerHooks({
  load(url, context, next) {
    const sdk = /\\/node_modules\\/(openai|@anthropic-ai\\/sdk|@google\\/genai)\\//.exec(url)?.[1];
    if (sdk !== undefined && !seen.has(sdk)) {
      seen.add(sdk);
      const when = fs.existsSync(process.env.PENGUIN_PORT_FILE) ? "after" : "before";
      fs.appendFileSync(process.env.SDKS, sdk + " " + when + " the announcement\\n");
    }
    return next(url, context);
  },
});
`;

it("loads the default model's client once the server answers, and no other provider's", async () => {
  expect(fs.existsSync(entry), `${entry} is missing: build the server first`).toBe(true);
  const root = await makeTempRoot();
  const recorder = path.join(root, "recorder.mjs");
  const sdks = path.join(root, "sdks.txt");
  fs.writeFileSync(recorder, RECORDER);
  await saveProjectConfig(root, DEFAULT_PROJECT_ID, {
    default_model: { provider: "local", model_id: "some-model" },
    providers: {
      local: { base_url: "http://127.0.0.1:9/v1", client_type: "openai-chat", api_key: "none" },
    },
    models: [{ provider: "local", model_id: "some-model" }],
  });

  const child = spawn(process.execPath, ["--import", pathToFileURL(recorder).href, entry], {
    cwd: root,
    env: {
      ...process.env,
      PENGUIN_HOME: root,
      PENGUIN_WEB_DB: path.join(root, "web.db"),
      HOST: "127.0.0.1",
      PORT: "0",
      PENGUIN_PORT_FILE: path.join(root, "port"),
      PENGUIN_SEED_ADMIN_PASSWORD: "client-test-password-1234",
      SDKS: sdks,
    },
    stdio: "ignore",
  });
  const closed = new Promise((resolve) => child.once("close", resolve));
  try {
    await vi.waitFor(() => expect(fs.existsSync(sdks)).toBe(true), {
      timeout: 30_000,
      interval: 50,
    });
  } finally {
    child.kill("SIGTERM");
    await closed;
  }
  expect(fs.readFileSync(sdks, "utf8")).toBe("openai after the announcement\n");
}, 60_000);
