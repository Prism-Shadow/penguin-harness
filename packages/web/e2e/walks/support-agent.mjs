/**
 * The walk "A support Agent that builds itself": from a product document and one sentence, the
 * default Agent makes a customer service Agent and the questions to test it with, and improves it
 * round after round. The person watches the scores and asks the finished Agent a question.
 */
import { fileURLToPath } from "node:url";
import { WORDS as CONVERSATION, expect } from "./conversation.mjs";
import {
  answered,
  closeApp,
  deleteAgent,
  openConversation,
  send,
  startChatWith,
  write,
} from "./agents-and-apps.mjs";
import {
  WORDS as WORKBENCH,
  benchmarkCard,
  deleteBenchmark,
  evaluations,
  openBenchmark,
  openWorkbench,
  readScores,
} from "./self-evolution-workbench.mjs";

const document = (name) =>
  fileURLToPath(new URL(`../../../../packages/landing/public/practice/${name}`, import.meta.url));

/** What the person reads and types, word for word as in the steps. */
export const WORDS = {
  en: {
    document: document("shop-guide.md"),
    more: "More input options",
    upload: /^Upload file/,
    agent: "Shop Helper",
    request:
      "From this file, make a support Agent named Shop Helper and 3 hard questions that it first scores under 50 on, in the Self-Evolution Workbench. Improve it until it scores 90, in 3 rounds at most. Ask me nothing.",
    close: "Close",
    question: "I opened the speaker and used it for 20 days. It works. Can I return it?",
    refusal: /\b(no|not|cannot|can't|unable|unfortunately)\b/i,
  },
  zh: {
    document: document("shop-guide.zh.md"),
    more: "更多输入方式",
    upload: /^上传文件/,
    agent: "小店客服",
    request:
      "照这份文件做一个客服 Agent，叫小店客服。在自进化工作台里出 3 道它起初不到 50 分的难题，再改进到 90 分，最多 3 轮。不用问我。",
    close: "关闭",
    question: "音箱拆封用了 20 天，没有坏，还能退吗？",
    refusal: /不能|不可以|无法|不支持|不符合|不行/,
  },
};

const fileName = (path) => path.split(/[\\/]/).at(-1);

/** Each version of the Agent scored higher than the one before it. */
async function expectRising(workbench) {
  const [latest, ...older] = await readScores(workbench);
  let next = latest;
  for (const one of older) {
    expect(next.version).toBeGreaterThan(one.version);
    expect(next.score).toBeGreaterThan(one.score);
    next = one;
  }
}

const appears = (locator) =>
  locator.waitFor({ timeout: 5_000 }).then(
    () => true,
    () => false,
  );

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
    await page.getByRole("button", { name: words.more, exact: true }).click();
    const chosen = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: words.upload }).click();
    await (await chosen).setFiles(words.document);
    await expect(page.getByText(fileName(words.document))).toBeVisible();
  },

  async (ctx) => {
    const { page, lang } = ctx;
    await write(ctx, WORDS[lang].request);
    await send(ctx);
    ctx.conversation = page.url();
    await expect(page.getByRole("main").getByText(WORDS[lang].request)).toBeVisible();
  },

  async (ctx) => {
    const { agent } = WORDS[ctx.lang];
    const { title } = WORKBENCH[ctx.lang];
    ctx.workbench = await openWorkbench(ctx);
    // The list is read when the app opens, so a person closes it and opens it again.
    await expect(async () => {
      const card = benchmarkCard(ctx.workbench, agent);
      if (!(await appears(card))) {
        await closeApp(ctx, title);
        ctx.workbench = await openWorkbench(ctx);
      }
      await card.scrollIntoViewIfNeeded({ timeout: 5_000 });
    }).toPass({ timeout: ctx.waitMs, intervals: [5_000] });
  },

  async (ctx) => {
    await expect(async () => {
      await openBenchmark(ctx, ctx.workbench, WORDS[ctx.lang].agent);
      await expect(evaluations(ctx.workbench).nth(1)).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: ctx.waitMs, intervals: [5_000] });
    await expectRising(ctx.workbench);
  },

  async (ctx) => {
    await openConversation(ctx);
    await answered(ctx, 1);
  },

  async (ctx) => {
    ctx.workbench = await openWorkbench(ctx);
    await openBenchmark(ctx, ctx.workbench, WORDS[ctx.lang].agent);
    await expect(evaluations(ctx.workbench).nth(1)).toBeVisible();
    await expectRising(ctx.workbench);
    await evaluations(ctx.workbench).first().getByRole("button").click();
    const details = ctx.workbench.getByRole("dialog");
    // A line for each question, under the one with the names of the columns.
    await expect(details.getByRole("row")).toHaveCount(4);
  },

  async (ctx) => {
    const words = WORDS[ctx.lang];
    const details = ctx.workbench.getByRole("dialog");
    await details.getByRole("button", { name: words.close, exact: true }).last().click();
    await startChatWith(ctx, words.agent);
    await write(ctx, words.question);
    await send(ctx);
    await answered(ctx, 1);
    const answer = ctx.page.getByRole("main");
    await expect(answer.getByText(/14/).last()).toBeVisible();
    await expect(answer.getByText(words.refusal).last()).toBeVisible();
  },
];

export async function cleanUp(ctx) {
  await deleteBenchmark(ctx, WORDS[ctx.lang].agent);
  await deleteAgent(ctx, WORDS[ctx.lang].agent);
}
