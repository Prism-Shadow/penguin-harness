/**
 * e2e auth helper: with signup disabled, test users are always provisioned via
 * the built-in admin account, then logged in. The seeded admin password is
 * random in production; run.sh starts the e2e server with
 * PENGUIN_SEED_ADMIN_PASSWORD=penguin-2026 to pin it to the constant below.
 * A single e2e run shares one data root, and provisioning is idempotent
 * (reuses the user if it already exists) so a single spec can be rerun on its
 * own.
 */
import { request, test } from "@playwright/test";

const BASE = process.env.BASE_URL;
export const ADMIN_ID = "admin";
export const ADMIN_PASSWORD = "penguin-2026";

/** Log in: the cookie lands in the given request context (page.request is the browser context); returns user. */
export async function login(ctx, userId, password) {
  // The server may close an idle connection just as this request goes out on it.
  const post = () =>
    ctx.post(`${BASE}/api/auth/login`, { data: { userId, password }, maxRetries: 2 });
  let res = await post();
  // The page is served before the API is: until then the server answers 503 "starting".
  for (let tries = 0; res.status() === 503 && tries < 60; tries++) {
    await new Promise((done) => setTimeout(done, 500));
    res = await post();
  }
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

/** Provision the user and log ctx in as them; returns user. */
export async function provisionAndLogin(ctx, userId, password) {
  await provisionUser(userId, password);
  return login(ctx, userId, password);
}

/**
 * A user name for this try of the test: `--repeat-each` and `--retries` run a test again against the
 * same data root, where the Projects, Agents and drafts of the run before already exist, so each
 * run provisions its own user.
 */
export function userFor(base) {
  const { repeatEachIndex, retry } = test.info();
  return `${base}${repeatEachIndex || ""}${retry ? `_retry${retry}` : ""}`;
}
