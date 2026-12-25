/**
 * e2e auth helper: with signup disabled, test users are always provisioned via
 * the built-in admin account, then logged in. The seeded admin password is
 * random in production; run.sh starts the e2e server with
 * PENGUIN_SEED_ADMIN_PASSWORD=penguin-2026 to pin it to the constant below.
 * A single e2e run shares one data root, and provisioning is idempotent
 * (reuses the user if it already exists) so a single spec can be rerun on its
 * own.
 */
import { request } from "@playwright/test";

const BASE = process.env.BASE_URL;
export const ADMIN_ID = "admin";
export const ADMIN_PASSWORD = "penguin-2026";

/** Log in: the cookie lands in the given request context (page.request is the browser context); returns user. */
export async function login(ctx, userId, password) {
  const res = await ctx.post(`${BASE}/api/auth/login`, { data: { userId, password } });
  if (!res.ok()) {
    throw new Error(`login ${userId} failed: ${res.status()} ${await res.text()}`);
  }
  return (await res.json()).user;
}

/** Admin creates the user (409 is treated as already-exists, idempotent). */
export async function provisionUser(userId, password) {
  const adminCtx = await request.newContext();
  await login(adminCtx, ADMIN_ID, ADMIN_PASSWORD);
  const created = await adminCtx.post(`${BASE}/api/admin/users`, { data: { userId, password } });
  if (!created.ok() && created.status() !== 409) {
    throw new Error(`create user ${userId} failed: ${created.status()} ${await created.text()}`);
  }
  await adminCtx.dispose();
}

/**
 * Provision the user and log ctx in as them; returns user. The new-user guide is put away for them:
 * its panel in the page's corner is no part of what the specs look at.
 */
export async function provisionAndLogin(ctx, userId, password) {
  await provisionUser(userId, password);
  const user = await login(ctx, userId, password);
  const closed = await ctx.patch(`${BASE}/api/getting-started`, { data: { view: "closed" } });
  if (!closed.ok()) throw new Error(`closing the new-user guide failed: ${closed.status()}`);
  return user;
}
