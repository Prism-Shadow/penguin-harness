/**
 * The walk "Browser automation": an Agent does a chore in the person's own signed-in Chrome, once
 * on request and then every day by itself.
 *
 * `ctx.context` is that Chrome, with the extension of packages/browser-extension loaded, and
 * PenguinHarness is open in it. `ctx.shop` is `{ url }`: https://penguin.ooo/practice/shop/, or the
 * same page (packages/landing/public/practice/shop) served from this checkout. `ctx.account` is
 * the name at the foot of the sidebar. The rest of `ctx` is every walk's.
 */
import {
  FIRST_RUN_MS,
  archiveConversation,
  createDailyTask,
  deleteTask,
  expect,
  finishedReplies,
  startConversation,
} from "./conversation.mjs";

/** What the person writes, word for word as in the steps, for the page at `url`. */
export const CHORE = {
  en: (url) =>
    `Open ${url} in the browser and submit the daily report with the number of today's orders and their total amount.`,
  zh: (url) => `用浏览器打开 ${url} ，把今日订单的笔数和合计金额填进日报并提交。`,
};

export const TASK = "daily-report";

/** The page is called "Browser" where Settings does not name it after its plugin. */
const BROWSER = {
  en: {
    settings: "Settings",
    close: "Close",
    browser: /^Browser( Automation)?$/,
    connectYourChrome: "Connect your Chrome",
    revoke: "Revoke",
  },
  zh: {
    settings: "设置",
    close: "关闭",
    browser: /^浏览器(自动化)?$/,
    connectYourChrome: "连接你的 Chrome",
    revoke: "撤销",
  },
};

/** The extension's own pages, which follow Chrome's language and not PenguinHarness's. */
const EXTENSION = {
  en: {
    settings: "Settings",
    server: "Server address",
    code: "Pairing code",
    connect: "Connect",
    connected: "Connected",
  },
  "zh-CN": {
    settings: "设置",
    server: "服务器地址",
    code: "配对码",
    connect: "连接",
    connected: "已连接",
  },
};

const SHOP = {
  en: {
    language: "English",
    user: "User",
    password: "Password",
    signIn: "Sign in",
    orders: "Orders today",
    report: "Daily report",
    add: "Add an order",
    line: (orders, total) => `${orders} orders, ${total} in total`,
    reset: "Sign out and clear",
  },
  zh: {
    language: "中文",
    user: "账号",
    password: "密码",
    signIn: "登录",
    orders: "今日订单",
    report: "日报",
    add: "加一笔订单",
    line: (orders, total) => `${orders} 笔订单，合计 ${total}`,
    reset: "清空并退出",
  },
};

/** Settings › Browser Automation, from the person's name at the foot of the sidebar. */
async function openBrowserSettings({ page, lang, account }) {
  const words = BROWSER[lang];
  await page.bringToFront();
  await page.getByRole("button", { name: account }).last().click();
  await page.getByRole("menuitem", { name: words.settings, exact: true }).click();
  const settings = page.getByRole("dialog", { name: words.settings });
  await settings.getByRole("button", { name: words.browser }).click();
  return settings;
}

/**
 * The page behind the extension's icon: its little window, whose "Settings" opens this, or goes
 * back to it where Chrome still has it open from installing the extension.
 */
async function openPairingPage({ context }) {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const popup = await context.newPage();
  await popup.goto(new URL("/pages/popup.html", worker.url()).href);
  const words = EXTENSION[await popup.locator("html").getAttribute("lang")];
  await popup.getByRole("button", { name: words.settings, exact: true }).click();
  const open = () => context.pages().find((tab) => tab.url().endsWith("/pages/pair.html"));
  await expect.poll(() => open() !== undefined).toBe(true);
  if (!popup.isClosed()) await popup.close();
  return { pairing: open(), words };
}

/** The shop's tab, on the page behind `link`. */
async function lookAtShop({ shopTab, lang }, link) {
  await shopTab.bringToFront();
  await shopTab.getByRole("link", { name: SHOP[lang][link], exact: true }).click();
  await expect(shopTab.getByRole("heading", { name: SHOP[lang][link], exact: true })).toBeVisible();
}

export async function prepare({ page }) {
  await page.goto("/chat/new");
}

export const steps = [
  async (ctx) => {
    const settings = await openBrowserSettings(ctx);
    await settings.getByRole("button", { name: BROWSER[ctx.lang].connectYourChrome }).click();
    ctx.offer = ctx.page.getByRole("dialog", { name: BROWSER[ctx.lang].connectYourChrome });
    await expect(ctx.offer.getByTestId("browser-pairing-code")).toHaveText(/^[A-Za-z0-9_-]{43}$/);
  },

  async (ctx) => {
    const { pairing, words } = await openPairingPage(ctx);
    const copied = (part) => ctx.offer.getByTestId(`browser-pairing-${part}`).innerText();
    await pairing.getByRole("textbox", { name: words.server }).fill(await copied("server"));
    await pairing.getByRole("textbox", { name: words.code }).fill(await copied("code"));
    await pairing.getByRole("button", { name: words.connect, exact: true }).click();
    ctx.seen = pairing;
    await expect(
      pairing.getByRole("listitem").filter({ hasText: words.connected }).first(),
    ).toBeVisible();
  },

  async (ctx) => {
    const words = SHOP[ctx.lang];
    ctx.shopTab = await ctx.context.newPage();
    ctx.seen = ctx.shopTab;
    await ctx.shopTab.goto(ctx.shop.url);
    await ctx.shopTab.getByRole("combobox", { name: "Language" }).selectOption(words.language);
    await ctx.shopTab.getByRole("textbox", { name: words.user }).fill("keeper");
    await ctx.shopTab.getByLabel(words.password).fill("open-sesame");
    await ctx.shopTab.getByRole("button", { name: words.signIn, exact: true }).click();
    await expect(ctx.shopTab.getByRole("heading", { name: words.orders })).toBeVisible();
    await expect(ctx.shopTab.locator("tbody").getByRole("row")).toHaveCount(3);
  },

  async (ctx) => {
    ctx.seen = ctx.page;
    await ctx.page.bringToFront();
    // The offer closed by itself when Chrome connected.
    const settings = ctx.page.getByRole("dialog", { name: BROWSER[ctx.lang].settings });
    await settings.getByRole("button", { name: BROWSER[ctx.lang].close, exact: true }).click();
    await startConversation(ctx, CHORE[ctx.lang](ctx.shop.url));
    await expect(finishedReplies(ctx)).toHaveCount(1, { timeout: ctx.waitMs });
  },

  async (ctx) => {
    ctx.seen = ctx.shopTab;
    await lookAtShop(ctx, "report");
    await expect(ctx.shopTab.getByRole("listitem")).toHaveCount(1);
    await expect(ctx.shopTab.getByRole("listitem")).toContainText(SHOP[ctx.lang].line(3, "100.00"));
  },

  async (ctx) => {
    await lookAtShop(ctx, "orders");
    await ctx.shopTab.getByRole("button", { name: SHOP[ctx.lang].add, exact: true }).click();
    await expect(ctx.shopTab.locator("tbody").getByRole("row")).toHaveCount(4);
  },

  async (ctx) => {
    ctx.seen = ctx.page;
    await ctx.page.bringToFront();
    await createDailyTask(ctx, { name: TASK, prompt: CHORE[ctx.lang](ctx.shop.url) });
  },

  async (ctx) => {
    ctx.seen = ctx.shopTab;
    await lookAtShop(ctx, "report");
    await expect(ctx.shopTab.getByRole("listitem")).toHaveCount(2, {
      timeout: FIRST_RUN_MS + ctx.waitMs,
    });
    await expect(ctx.shopTab.getByRole("listitem").nth(1)).toContainText(
      SHOP[ctx.lang].line(4, "160.00"),
    );
    // The Agent closes its tab and answers after that: cleaning up meanwhile would strand the tab.
    await finishedReplies(ctx)
      .nth(1)
      .waitFor({ timeout: ctx.waitMs })
      .catch(() => {});
  },
];

export async function cleanUp(ctx) {
  const words = BROWSER[ctx.lang];
  await ctx.shopTab.getByRole("button", { name: SHOP[ctx.lang].reset, exact: true }).click();
  await ctx.page.bringToFront();
  await deleteTask(ctx, TASK);
  await archiveConversation(ctx);
  const settings = await openBrowserSettings(ctx);
  await settings.getByRole("button", { name: words.revoke, exact: true }).click();
  await ctx.page
    .getByRole("dialog", { name: words.revoke })
    .getByRole("button", { name: words.revoke, exact: true })
    .click();
  await expect(settings.getByRole("button", { name: words.connectYourChrome })).toBeVisible();
}
