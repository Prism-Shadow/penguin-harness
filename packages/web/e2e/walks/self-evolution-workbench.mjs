/**
 * What the walks do in the Self-Evolution Workbench, in both languages, by the words a person
 * reads on screen: open a Benchmark, read its scores, wait for a task, and delete the Benchmark.
 */
import { expect } from "./conversation.mjs";
import { openApp } from "./agents-and-apps.mjs";

export const WORDS = {
  en: {
    title: "Self-Evolution Workbench",
    createManually: "Create manually",
    backToList: "Back to list",
    evaluate: "Evaluate",
    optimize: "Optimize",
    done: "Done",
    deleteBenchmark: "Delete Benchmark",
    delete: "Delete",
  },
  zh: {
    title: "自进化工作台",
    createManually: "手动创建",
    backToList: "返回列表",
    evaluate: "评估",
    optimize: "优化",
    done: "已结束",
    deleteBenchmark: "删除 Benchmark",
    delete: "删除",
  },
};

export const openWorkbench = (ctx) => openApp(ctx, WORDS[ctx.lang].title);

export const benchmarkCard = (workbench, title) =>
  workbench.getByRole("listitem").filter({ has: workbench.getByText(title, { exact: true }) });

const backToList = ({ lang }, workbench) =>
  workbench.getByRole("button", { name: WORDS[lang].backToList });

/** Opens a Benchmark from the list; from a Benchmark's own page, goes back to the list first. */
export async function openBenchmark(ctx, workbench, title) {
  const back = backToList(ctx, workbench);
  const card = benchmarkCard(workbench, title);
  await expect(back.or(card).first()).toBeVisible();
  if (await back.isVisible()) await back.click();
  await card.getByText(title, { exact: true }).click();
  await expect(back).toBeVisible();
}

/** The rows under "Evaluations", newest first. */
export const evaluations = (workbench) =>
  workbench.getByRole("row").filter({ has: workbench.getByRole("cell") });

/** What the rows say, newest first: the Agent's version and its score. */
export async function readScores(workbench) {
  const rows = await evaluations(workbench).all();
  return Promise.all(
    rows.map(async (row) => {
      const cells = await row.getByRole("cell").allInnerTexts();
      return { version: Number(cells[2].replace(/^v/, "")), score: Number(cells[5]) };
    }),
  );
}

/** The newest task of its kind under "Tasks" on a Benchmark's page. */
export const task = ({ lang }, workbench, kind) =>
  workbench
    .getByRole("listitem")
    .filter({ hasText: new RegExp(`^${WORDS[lang][kind]}`) })
    .first();

export const taskDone = async (ctx, workbench, kind) =>
  expect(task(ctx, workbench, kind)).toContainText(WORDS[ctx.lang].done, { timeout: ctx.waitMs });

export async function deleteBenchmark(ctx, title) {
  const { lang } = ctx;
  const words = WORDS[lang];
  const workbench = await openWorkbench(ctx);
  const back = backToList(ctx, workbench);
  const card = benchmarkCard(workbench, title);
  await expect(back.or(card).first()).toBeVisible();
  if (await back.isVisible()) await back.click();
  // The list reads itself again a moment after it is there, and a question asked before then goes.
  await expect(async () => {
    await card.getByRole("button", { name: words.deleteBenchmark, exact: true }).click();
    await workbench
      .getByRole("dialog")
      .getByRole("button", { name: words.delete, exact: true })
      .click({ timeout: 3_000 });
    await expect(card).toHaveCount(0, { timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
}
