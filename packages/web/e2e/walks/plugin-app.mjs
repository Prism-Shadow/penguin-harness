/**
 * The walk "One sentence, one finance app": a sentence makes a money book in the App Center, the
 * person uses it, and a second sentence changes it while it is open, with the entries kept.
 */
import { WORDS as CONVERSATION, expect } from "./conversation.mjs";
import {
  answered,
  appWindow,
  openApp,
  openConversation,
  removeApp,
  send,
  switchToApp,
  write,
} from "./agents-and-apps.mjs";

/** What the person reads and types, word for word as in the steps. */
export const WORDS = {
  en: {
    app: "Money Book",
    build: "Build New App",
    blank: "<Enter your idea>",
    idea: "A finance app named Money Book: I fill in Amount and Note, then press Income or Expense. Show this month's income, expenses and balance.",
    amount: "Amount",
    note: "Note",
    income: "Income",
    expense: "Expense",
    add: /^(Add|Save|Record)/,
    salary: "Salary",
    rent: "Rent",
    change: "Add a monthly budget of 2000 to Money Book and show how much is left.",
  },
  zh: {
    app: "小账本",
    build: "构建新应用",
    blank: "<输入你的想法>",
    idea: "记账应用，叫小账本：填金额和说明，点收入或支出记一笔，显示本月收入、支出和结余。",
    amount: "金额",
    note: "说明",
    income: "收入",
    expense: "支出",
    add: /^(添加|保存|记一笔)/,
    salary: "工资",
    rent: "房租",
    change: "给小账本加一个每月预算，设为 2000，并显示还剩多少。",
  },
};

/** The number on its own, however the app writes it: 3800, 3,800 or 3,800.00. */
const amount = (number) =>
  new RegExp(
    `(?<![\\d.,])${String(number).replace(/(\d)(\d{3})$/, "$1,?$2")}(?:\\.0+)?(?![\\d]|,\\d)`,
  );

/** Enters one amount. An app that wants the kind chosen first has a button to add it with. */
async function enter({ lang }, app, { kind, sum, note }) {
  const words = WORDS[lang];
  // Only what can be typed into: an app may also call the currency beside it "Amounts in USD".
  const field = (name) =>
    app
      .getByRole("textbox", { name })
      .or(app.getByRole("spinbutton", { name }))
      .filter({ visible: true })
      .first();
  await field(words.note).fill(note);
  await field(words.amount).fill(String(sum));
  await app.getByRole("button", { name: words[kind] }).first().click();
  const entry = app.getByText(note).filter({ visible: true }).first();
  const add = app.getByRole("button", { name: words.add }).first();
  await expect(entry.or(add).first()).toBeVisible();
  if (!(await entry.isVisible())) await add.click();
  await expect(entry).toBeVisible();
}

export async function prepare({ page }) {
  await page.goto("/chat/new");
}

export const steps = [
  async ({ page, lang }) => {
    const words = WORDS[lang];
    await page
      .getByRole("button", { name: CONVERSATION[lang].newChat, exact: true })
      .first()
      .click();
    await page.getByRole("button", { name: words.build, exact: true }).click();
    const box = page.getByRole("textbox", { name: CONVERSATION[lang].message });
    await expect(box).toHaveValue(new RegExp(words.blank));
  },

  async (ctx) => {
    const { blank, idea } = WORDS[ctx.lang];
    // Newer releases have the blank selected already.
    const box = ctx.page.getByRole("textbox", { name: CONVERSATION[ctx.lang].message });
    await box.focus();
    await box.evaluate((field, words) => {
      const start = field.value.indexOf(words);
      field.setSelectionRange(start, start + words.length);
    }, blank);
    await ctx.page.keyboard.type(idea);
    await expect(box).toHaveValue(
      new RegExp(`\\n${idea.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\n|$)`),
    );
    await send(ctx);
    ctx.conversation = ctx.page.url();
    await answered(ctx, 1);
  },

  async (ctx) => {
    const app = await openApp(ctx, WORDS[ctx.lang].app);
    await expect(app.getByText(amount(0)).filter({ visible: true }).first()).toBeVisible();
  },

  async (ctx) => {
    const { app: title, salary, rent } = WORDS[ctx.lang];
    const app = appWindow(ctx, title);
    await enter(ctx, app, { kind: "income", sum: 5000, note: salary });
    await enter(ctx, app, { kind: "expense", sum: 1200, note: rent });
    await expect(app.getByText(amount(3800)).filter({ visible: true }).first()).toBeVisible();
  },

  async (ctx) => {
    await openConversation(ctx);
    await answered(ctx, 1);
    await write(ctx, WORDS[ctx.lang].change);
    await send(ctx);
    await answered(ctx, 2);
  },

  async (ctx) => {
    const { app: title, salary, rent } = WORDS[ctx.lang];
    const app = await switchToApp(ctx, title);
    await expect(app.getByText(amount(800)).filter({ visible: true }).first()).toBeVisible();
    await expect(app.getByText(salary).filter({ visible: true }).first()).toBeVisible();
    await expect(app.getByText(rent).filter({ visible: true }).first()).toBeVisible();
  },
];

export const cleanUp = (ctx) => removeApp(ctx, WORDS[ctx.lang].app);
