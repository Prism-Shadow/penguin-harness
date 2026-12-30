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
  openBenchmark,
  openWorkbench,
  readScores,
  task,
  taskDone,
} from "./self-evolution-workbench.mjs";

/** What the person reads and types, word for word as in the steps. */
export const WORDS = {
  en: {
    agent: "Helper",
    benchmark: "Message routing",
    formTitle: "Create a Benchmark manually",
    title: "Title",
    slug: "Directory suffix",
    caseTitle: "Case title",
    caseName: "Who takes it",
    statement: "Statement",
    question:
      'A customer writes: "Order A17: no sound." Which colleague takes it? Write only the name to answer.txt.',
    rubric: "Scoring rubric",
    marks: "40 points: answer.txt holds one name only. 60 points: the name is Maya.",
    createBenchmark: "Create Benchmark",
    noScores: "No evaluations yet",
    use: "Use",
    tested: /^Tested agent (?!'s)/,
    focus: "Focus",
    rule: "Messages with an order number go to Maya.",
    start: "Start",
    unseen: "Order B52 came without its cable. Which colleague takes it?",
    colleague: "Maya",
  },
  zh: {
    agent: "小助手",
    benchmark: "留言分派",
    formTitle: "手动创建 Benchmark",
    title: "标题",
    slug: "目录名后缀",
    caseTitle: "题目标题",
    caseName: "派单",
    statement: "题干",
    question: "顾客留言：“订单 A17 的耳机没声音。”交给哪位同事？只把名字写进 answer.txt。",
    rubric: "评分细则",
    marks: "40 分：只写了一个名字。60 分：名字是小雨。",
    createBenchmark: "创建 Benchmark",
    noScores: "暂无评估记录",
    use: "使用",
    tested: /^被测智能体 /,
    focus: "优化重点",
    rule: "带订单号的留言都交给小雨。",
    start: "开始",
    unseen: "订单 B52 少发了一根线，交给哪位同事？",
    colleague: "小雨",
  },
};

const AGENT_ID = "helper";
const CASE_SLUG = "who";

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
    await taskDone(ctx, ctx.workbench, "evaluate");
    await openBenchmark(ctx, ctx.workbench, WORDS[ctx.lang].benchmark);
    await expect.poll(() => readScores(ctx.workbench)).toHaveLength(1);
    const [first] = await readScores(ctx.workbench);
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
    await taskDone(ctx, ctx.workbench, "optimize");
    await openBenchmark(ctx, ctx.workbench, WORDS[ctx.lang].benchmark);
    await expect.poll(async () => (await readScores(ctx.workbench)).length).toBeGreaterThan(1);
    const [latest, ...older] = await readScores(ctx.workbench);
    expect(latest.version).toBeGreaterThan(1);
    expect(latest.score).toBeGreaterThan(older.at(-1).score);
  },

  async (ctx) => {
    const words = WORDS[ctx.lang];
    await startChatWith(ctx, words.agent);
    await write(ctx, words.unseen);
    await send(ctx);
    await answered(ctx, 1);
    await expect(ctx.page.getByRole("main").getByText(words.colleague).last()).toBeVisible();
  },
];

export async function cleanUp(ctx) {
  await deleteBenchmark(ctx, WORDS[ctx.lang].benchmark);
  await deleteAgent(ctx, WORDS[ctx.lang].agent);
}
