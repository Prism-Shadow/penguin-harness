/**
 * Playwright global setup: the e2e server records workbench versions with the host's `git`.
 *
 * The default engine, gitoxide, needs a native addon that a release ships and a checkout does not
 * build, so without this the server has no Agent State engine at all: nothing is recorded, and
 * every version history answers 500. Picking Git CLI is what an administrator does in Settings;
 * the save enables its plugin. Runs before every spec, as the plugin joins the running server.
 */
import { request } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";

const GROUP = "agent-state-history";
const ENGINE = "agent-state-gitcl";
const READY_TIMEOUT_MS = 30_000;

export default async function useGitCliEngine() {
  const url = `${process.env.BASE_URL}/api/admin/plugin-config`;
  const admin = await request.newContext();
  try {
    await login(admin, ADMIN_ID, ADMIN_PASSWORD);
    const saved = await admin.put(url, { data: { name: GROUP, values: { engine: ENGINE } } });
    if (!saved.ok()) throw new Error(`pick ${ENGINE}: ${saved.status()} ${await saved.text()}`);
    const deadline = Date.now() + READY_TIMEOUT_MS;
    for (;;) {
      const { plugins } = await (await admin.get(url)).json();
      const group = plugins.find((plugin) => plugin.name === GROUP);
      if (group?.values.versions?.[ENGINE] !== undefined) return;
      if (Date.now() > deadline) {
        throw new Error(`${ENGINE} is not ready: ${JSON.stringify(group?.notices)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  } finally {
    await admin.dispose();
  }
}
