/**
 * The walk "An Agent that improves itself": the person writes a test for an Agent of theirs, the
 * Self-Evolution Workbench scores it and optimizes it, and the next version scores higher and
 * knows the rule in a case the test did not have.
 */
import { expect } from "./conversation.mjs";
import {
  answered,
  createAgent,
  deleteAgent,
  send,
  startChatWith,
  write,
} from "./agents-and-apps.mjs";
import {
  WORDS as WORKBENCH,
  deleteBenchmark,
  openWorkbench,
  task,
  waitForScores,
} from "./self-evolution-workbench.mjs";

/** What the person reads and types, word for word as in the steps. */
export const WORDS = {
  en: {
    agent: "Helper",
    benchmark: "Customer replies",
    formTitle: "Create a Benchmark manually",
    title: "Title",
    slug: "Directory suffix",
    caseTitle: "Case title",
    caseName: "A reply",
    statement: "Statement",
    question:
      "A customer writes: My headphones have no sound. Write a one-sentence reply and save it as reply.txt.",
    rubric: "Scoring rubric",
    marks: "40 points: the reply offers help. 60 points: it is signed Maya, Corner Shop.",
    createBenchmark: "Create Benchmark",
    noScores: "No evaluations yet",
    use: "Use",
    tested: /^Tested agent (?!'s)/,
    focus: "Focus",
    rule: "Sign every reply to a customer: Maya, Corner Shop.",
    start: "Start",
    unseen: "A customer writes: The cable is missing. Write a one-sentence reply.",
    signature: /Maya, Corner Shop/,
  },
  zh: {
    agent: "小助手",
    benchmark: "顾客回复",
    formTitle: "手动创建 Benchmark",
    title: "标题",
    slug: "目录名后缀",
    caseTitle: "题目标题",
    caseName: "写回复",
    statement: "题干",
    question: "顾客留言：耳机没有声音。写一句回复，存成 reply.txt。",
    rubric: "评分细则",
    marks: "40 分：回复表示会帮忙。60 分：结尾署名是街角小店小雨。",
    createBenchmark: "创建 Benchmark",
    noScores: "暂无评估记录",
    use: "使用",
    tested: /^被测智能体 /,
    focus: "优化重点",
    rule: "回复顾客时，结尾都署名：街角小店小雨。",
    start: "开始",
    unseen: "顾客留言：少发了一根线。写一句回复。",
    signature: /街角小店[\s，,]*小雨/,
  },
};

const AGENT_ID = "helper";
const CASE_SLUG = "reply";

/** Presses "Use", picks the tab and the Agent, lets `fill` do the rest, and presses "Start". */
async function use(ctx, tab, fill = async () => {}) {
  const words = WORDS[ctx.lang];
  const { workbench } = ctx;
  await workbench.getByRole("button", { name: words.use, exact: true }).click();
  const form = workbench.getByRole("dialog");
  await form.getByRole("button", { name: WORKBENCH[ctx.lang][tab], exact: true }).click();
  const tested = form.getByRole("button", { name: words.tested });
  if (!(await tested.innerText()).includes(words.agent)) {
    await tested.click();
    await workbench.getByRole("option", { name: words.agent, exact: true }).click();
  }
  await fill(form);
  await form.getByRole("button", { name: words.start, exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(task(ctx, workbench, tab)).toBeVisible();
}

export async function prepare({ page }) {
  await page.goto("/chat/new");
}

export const steps = [
  (ctx) => createAgent(ctx, { name: WORDS[ctx.lang].agent, id: AGENT_ID }),

  async (ctx) => {
    const words = WORDS[ctx.lang];
    ctx.workbench = await openWorkbench(ctx);
    await ctx.workbench
      .getByRole("button", { name: WORKBENCH[ctx.lang].createManually, exact: true })
      // An empty list has a second one in its middle.
      .first()
      .click();
    const form = ctx.workbench.getByRole("dialog", { name: words.formTitle });
    await form.getByRole("textbox", { name: words.title, exact: true }).fill(words.benchmark);
    await form.getByRole("textbox", { name: new RegExp(`^${words.slug}`) }).fill(CASE_SLUG);
    await form.getByRole("textbox", { name: words.caseTitle, exact: true }).fill(words.caseName);
    await expect(form.getByText(`CASE-001-${CASE_SLUG}`, { exact: true })).toBeVisible();
  },

  async (ctx) => {
    const words = WORDS[ctx.lang];
    const form = ctx.workbench.getByRole("dialog", { name: words.formTitle });
    await form
      .getByRole("textbox", { name: new RegExp(`^${words.statement}`) })
      .fill(words.question);
    await form.getByRole("textbox", { name: words.rubric, exact: true }).fill(words.marks);
    await form.getByRole("button", { name: words.createBenchmark, exact: true }).click();
    await expect(form).toHaveCount(0);
    await expect(ctx.workbench.getByText(words.noScores)).toBeVisible();
  },

  (ctx) => use(ctx, "evaluate"),

  async (ctx) => {
    const { benchmark } = WORDS[ctx.lang];
    const [first] = await waitForScores(ctx, benchmark, (scores) => scores.length === 1);
    expect(first.version).toBe(1);
    expect(first.score).toBeLessThan(100);
  },

  (ctx) =>
    use(ctx, "optimize", (form) =>
      form
        .getByRole("textbox", { name: WORDS[ctx.lang].focus, exact: true })
        .fill(WORDS[ctx.lang].rule),
    ),

  async (ctx) => {
    const { benchmark } = WORDS[ctx.lang];
    const scores = await waitForScores(ctx, benchmark, ({ length }) => length > 1);
    const [latest, ...older] = scores;
    expect(latest.version).toBeGreaterThan(1);
    expect(latest.score).toBeGreaterThan(older.at(-1).score);
  },

  async (ctx) => {
    const words = WORDS[ctx.lang];
    await startChatWith(ctx, words.agent);
    await write(ctx, words.unseen);
    await send(ctx);
    await answered(ctx, 1);
    await expect(ctx.page.getByRole("main").getByText(words.signature).last()).toBeVisible();
  },
];

export async function cleanUp(ctx) {
  await deleteBenchmark(ctx, WORDS[ctx.lang].benchmark);
  await deleteAgent(ctx, WORDS[ctx.lang].agent);
}
