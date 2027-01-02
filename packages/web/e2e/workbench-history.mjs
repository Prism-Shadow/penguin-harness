/**
 * Workbench versions, on a server built from this checkout.
 *
 * A released server records them with its native Git engine, which a plain build of the checkout
 * does not have (it needs a Rust toolchain; the native engine has its own workflow). The Git CLI
 * engine writes the same repositories, and Settings lets an admin pick it, so a spec that reads
 * or restores versions picks it first, before the workbench it watches is loaded.
 */
import { request } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";

const BASE = process.env.BASE_URL;

export async function recordVersionsWithGitCli() {
  const admin = await request.newContext();
  try {
    await login(admin, ADMIN_ID, ADMIN_PASSWORD);
    const saved = await admin.put(`${BASE}/api/admin/plugin-config`, {
      data: { name: "agent-state-history", values: { engine: "agent-state-gitcl" } },
    });
    if (!saved.ok()) {
      throw new Error(`pick the Git CLI engine failed: ${saved.status()} ${await saved.text()}`);
    }
  } finally {
    await admin.dispose();
  }
}
