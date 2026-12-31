/** The pages of the app's shell with one of everything in them, for the specs that need one of them. */
import { expect, request } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const ORG = "folding";

/** The desktop shell's window bridge (packages/desktop/src/preload.ts), as a page sees it. */
export function standInBridge(platform) {
  window.penguinWindow = {
    platform,
    bandHeight: 38,
    isMaximized: () => false,
    onMaximizedChange: () => () => {},
    minimize() {},
    toggleMaximize() {},
    close() {},
    placeWindowButtons() {},
    setVibrancy() {},
    isVibrant: () => false,
    onVibrancyChange: () => () => {},
  };
}

/** Switches the app's company mode on: a setting of the whole installation, left on. */
export async function allowCompanyMode() {
  const admin = await request.newContext();
  await login(admin, ADMIN_ID, ADMIN_PASSWORD);
  const on = await admin.put(`${BASE}/api/admin/settings`, { data: { companyMode: true } });
  expect(on.ok()).toBe(true);
  await admin.dispose();
}

/**
 * Signs in as `user` with one of everything the pages show, and lists the pages: `{ name, path,
 * mode, ready, enter }`. `ready` is in the page once it is drawn; `enter(page)` does what the
 * address does not (a dock opened).
 */
export async function shellPages(page, user, password) {
  await allowCompanyMode();
  await provisionAndLogin(page.request, user, password);
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true });
  const ok = async (sent, ...also) => {
    const answer = await sent;
    expect([200, 201, ...also], await answer.text()).toContain(answer.status());
    return answer.json();
  };
  const { projects } = await ok(page.request.get(`${BASE}/api/projects`));
  const project = projects[0].projectId;
  const model = { provider: "custom", modelId: "claude-4-8" };
  await ok(
    page.request.put(`${BASE}/api/projects/${project}/models`, {
      data: {
        defaultModel: model,
        models: [
          { ...model, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
        ],
      },
    }),
  );
  const chats = [];
  for (const title of [
    "Billing exporter",
    "Refactor the nightly run so that it resumes after it",
    "Weekly notes",
  ]) {
    const { session } = await ok(
      page.request.post(`${BASE}/api/projects/${project}/agents/default_agent/sessions`, {
        data: model,
      }),
    );
    await ok(page.request.patch(`${BASE}/api/sessions/${session.sessionId}`, { data: { title } }));
    chats.push(`/chat/${session.sessionId}`);
  }
  await ok(
    page.request.post(`${BASE}/api/projects/${project}/organizations`, {
      data: { orgId: ORG, name: "Folding", mission: "Fold" },
    }),
    409,
  );
  await ok(
    page.request.post(`${BASE}/api/projects/${project}/organizations/${ORG}/channels`, {
      data: { channelId: "release", name: "发布", purpose: "" },
    }),
    409,
  );
  // A long reply, once: the transcript is there on every later visit.
  const talk = async (page) => {
    const messages = page.locator('[data-slot="message"]');
    await page.waitForTimeout(500);
    if ((await messages.count()) > 0) return;
    await page.getByPlaceholder(/输入消息|Type a message/).fill("scroll bounce test");
    await page.getByRole("button", { name: /^(发送|Send)$/ }).click();
    // Its last paragraph first: right after the click there is no Stop button yet either.
    await expect(page.getByText(/^Paragraph 80\./)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("button", { name: /^(停止|Stop)$/ })).toHaveCount(0, {
      timeout: 60_000,
    });
    await writtenOut(page);
  };
  const HEADER = '[data-slot="page-bar-row"] h1';
  const TOOLBAR = "[data-session-toolbar] h1";
  const org = (path) => ({
    name: `company ${path}`,
    path: `/org/${project}/${ORG}/${path}`,
    mode: "company",
    ready: path.startsWith("channels") ? "textarea" : HEADER,
  });
  return [
    { name: "conversation", path: chats[0], ready: TOOLBAR, enter: talk },
    { name: "agents", path: "/agents", ready: HEADER },
    // Its name stands in the page, under a trail on the bar.
    {
      name: "agent",
      path: "/agents/default_agent",
      ready: '[data-slot="settings-hero-title"]',
    },
    { name: "terminals", path: "/session-tools/terminal", ready: HEADER },
    { name: "machines", path: "/machines", ready: HEADER },
    { name: "usage", path: "/usage", ready: HEADER },
    { name: "tasks", path: "/tasks", ready: HEADER },
    org("overview"),
    org("chart"),
    org("tickets"),
    org("calendar"),
    org("finance"),
    org("handbook"),
    org("channels/release"),
  ].map((entry) => ({ mode: "dev", ...entry }));
}

/** Waits until the reply on screen is written out: its last lines come after the run has ended. */
export async function writtenOut(page) {
  const height = () =>
    page.locator('[data-find-region="conversation"]').evaluate((el) => el.scrollHeight);
  let was = await height();
  const grown = async () => {
    const by = (await height()) - was;
    was += by;
    return by;
  };
  await page.waitForTimeout(700);
  await expect.poll(grown, { intervals: [700], timeout: 60_000 }).toBe(0);
}

/** Opens one of `shellPages` with the sidebar open, and waits until it has settled. */
export async function openShellPage(page, entry) {
  await setAccountPrefs(page.request, { workMode: entry.mode });
  await page.goto(`${BASE}${entry.path}`);
  await expect(page.locator(entry.ready).filter({ visible: true }).first(), entry.name).toBeVisible(
    { timeout: 60_000 },
  );
  await page.evaluate(() => document.fonts.ready);
  await entry.enter?.(page);
  await foldSidebar(page, false);
  await page.waitForTimeout(500);
}

/** Folds or unfolds the sidebar, and waits until it stands. */
export async function foldSidebar(page, folded) {
  const shell = page.locator(`.ui-shell[data-sidebar="${folded ? "collapsed" : "expanded"}"]`);
  if ((await shell.count()) === 0)
    await page.locator('[data-slot="window-nav"] button').first().dispatchEvent("click");
  await expect(shell).toBeVisible();
  await expect(page.locator(".ui-shell[data-folding]")).toHaveCount(0);
}
