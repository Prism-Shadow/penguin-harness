/**
 * The walk "A support Agent that builds itself": from a product document and one sentence, the
 * default Agent makes a customer service Agent and the questions to test it with, and improves it
 * round after round. The person watches the scores and asks the finished Agent a question.
 */
import { fileURLToPath } from "node:url";
import { WORDS as CONVERSATION, expect } from "./conversation.mjs";
import { answered, closeApp, deleteAgent, send, startChatWith, write } from "./agents-and-apps.mjs";
import {
  WORDS as WORKBENCH,
  benchmarkCard,
  deleteBenchmark,
  evaluations,
  openWorkbench,
  openBenchmark,
  readScores,
} from "./self-evolution-workbench.mjs";

/** The guide as the person saved it: `ctx.guide`, or the file of this checkout. */
const savedGuide = ({ guide, lang }) =>
  guide ??
  fileURLToPath(
    new URL(`../../../../packages/landing/public/practice/${WORDS[lang].guide}`, import.meta.url),
  );

/** What the person reads and types, word for word as in the steps. */
export const WORDS = {
  en: {
    guide: "shop-guide.md",
    more: "More input options",
    upload: /^Upload file/,
    agent: "Shop Helper",
    request:
      "From this file, make a support Agent that knows it and, in the Self-Evolution Workbench, a Benchmark of 3 hard questions with strict rubrics. Name both Shop Helper. Score it, then improve it to 90 in 3 rounds at most. Ask me nothing.",
    question: "I opened the speaker and used it for 20 days. It works. Can I return it?",
    refusal: /\b(no|not|cannot|can't|unable|unfortunately)\b/i,
  },
  zh: {
    guide: "shop-guide.zh.md",
    more: "更多输入方式",
    upload: /^上传文件/,
    agent: "小店客服",
    request:
      "照这份文件做一个熟悉它的客服 Agent，再在自进化工作台里出一套 Benchmark：3 道难题，评分从严。两个都叫小店客服。先评一次分，再改进到 90 分，最多 3 轮，不用问我。",
    question: "音箱拆封用了 20 天，没有坏，还能退吗？",
    refusal: /不能|不可以|无法|不支持|不符合|不行/,
  },
};

/** The score the person asks for. */
const GOAL = 90;

const appears = (locator) =>
  locator.waitFor({ timeout: 5_000 }).then(
    () => true,
    () => false,
  );

export async function prepare({ page }) {
  await page.goto("/chat/new");
}

export const steps = [
  async (ctx) => {
    const { page, lang } = ctx;
    const words = WORDS[lang];
    await page
      .getByRole("button", { name: CONVERSATION[lang].newChat, exact: true })
      .first()
      .click();
    await page.getByRole("button", { name: words.more, exact: true }).click();
    const chosen = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: words.upload }).click();
    await (await chosen).setFiles(savedGuide(ctx));
    await expect(page.getByText(words.guide)).toBeVisible();
  },

  async (ctx) => {
    const { page, lang } = ctx;
    await write(ctx, WORDS[lang].request);
    await send(ctx);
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
    const { title } = WORKBENCH[ctx.lang];
    // "Back to list" shows the list as it was read: it is read again when the app opens.
    let scores;
    await expect(async () => {
      await closeApp(ctx, title);
      ctx.workbench = await openWorkbench(ctx);
      await openBenchmark(ctx, ctx.workbench, WORDS[ctx.lang].agent);
      await expect(evaluations(ctx.workbench).first()).toBeVisible({ timeout: 5_000 });
      scores = await readScores(ctx.workbench);
      const [latest, ...older] = scores;
      expect(older.length > 0 && latest.score >= GOAL, JSON.stringify(scores)).toBe(true);
    }).toPass({ timeout: ctx.waitMs, intervals: [20_000] });
    for (const [at, older] of scores.slice(1).entries()) {
      expect(scores[at].version).toBeGreaterThan(older.version);
      expect(scores[at].score).toBeGreaterThan(older.score);
    }
  },

  async (ctx) => {
    await evaluations(ctx.workbench).first().getByRole("button").click();
    const details = ctx.workbench.getByRole("dialog");
    // A line for each question, under the one with the names of the columns.
    await expect(details.getByRole("row")).toHaveCount(4);
  },

  async (ctx) => {
    const words = WORDS[ctx.lang];
    // The page keeps the list of Agents it has; it learns of one that another Agent made when it loads.
    await ctx.page.reload();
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
