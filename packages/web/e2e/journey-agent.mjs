/**
 * What the scripted Agent of the journey specs does in its shell: the file and server work a real
 * model does for the journeys, without the model. mock-llm.mjs answers their requests with a
 * command that runs this script in the conversation's Workspace, so everything around the model is
 * real — the shell tool, the server the Agent finds in its environment, the plugin library, the
 * workbench host.
 *
 *   build-app <en|zh>                  write a plugin package with one workbench, a small money book,
 *                                      into the Workspace, link it into the server and install it
 *                                      on the current Agent, as the penguin-plugin Skill says to
 *   update-app <en|zh>                 edit that package and install it again
 *   evaluate <benchmark dir> <model> <agent>
 *                                      append that Agent's first evaluation
 *   optimize <benchmark dir> <model> <agent> <rule>
 *                                      teach that Agent the rule and append its better evaluation
 *   build-support <document> <model>   make a customer service Agent from the document and a
 *                                      Benchmark with a case for each of its first three sections,
 *                                      then teach it a section a round and record every score
 *   draw [<picture>]                   have the Project's image model draw, from the picture when
 *                                      there is one, and then write down what changed
 *   file-report <shop>                 add up the practice shop's orders and file the report there
 *
 * `draw` and `file-report` work through `penguin`, as the multimodal-tools and browser-automation Skills say
 * to, and print the sentence the Agent answers with as `reply: …`.
 */
import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const APP = "money-book";
const [action, ...args] = process.argv.slice(2);

async function post(route, data) {
  const res = await fetch(`${process.env.PENGUIN_API_URL}/api/projects/${project}${route}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.PENGUIN_API_TOKEN}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error(`POST ${route}: ${res.status} ${await res.text()}`);
}

/** A temporary Workspace is <Agent folder>/workspaces/<name>. */
const project = process.env.PENGUIN_PROJECT_ID;
const agentDir = path.resolve("..", "..");
const agent = path.basename(agentDir);

const APP_WORDS = {
  en: {
    title: "Money Book",
    amount: "Amount",
    note: "Note",
    income: "Income",
    expense: "Expense",
    balance: "Balance",
    budget: "Monthly budget",
    left: "Left",
  },
  zh: {
    title: "小账本",
    amount: "金额",
    note: "说明",
    income: "收入",
    expense: "支出",
    balance: "结余",
    budget: "每月预算",
    left: "还剩",
  },
};

const page = (lang, budget) => {
  const words = APP_WORDS[lang];
  return `<!doctype html>
<html lang="${lang}">
  <head><meta charset="utf-8"><title>${words.title}</title></head>
  <body>
    <h1>${words.title}</h1>
    <p id="totals"></p>
    <form>
      <label>${words.amount} <input name="amount" inputmode="decimal" required></label>
      <label>${words.note} <input name="note" required></label>
      <button value="income">${words.income}</button>
      <button value="expense">${words.expense}</button>
    </form>
    <ul></ul>
    <script type="module">
      const words = ${JSON.stringify(words)};
      const budget = ${budget};
      const api = new URL("../api/entries", location.href);
      const show = async (answer) => {
        const { entries } = await (await answer).json();
        const sum = (kind) =>
          entries.reduce((total, entry) => total + (entry.kind === kind ? entry.amount : 0), 0);
        const [income, expense] = [sum("income"), sum("expense")];
        document.getElementById("totals").textContent = [
          words.income + " " + income,
          words.expense + " " + expense,
          words.balance + " " + (income - expense),
          ...(budget === null
            ? []
            : [words.budget + " " + budget, words.left + " " + (budget - expense)]),
        ].join(" / ");
        document.querySelector("ul").replaceChildren(
          ...entries.map(({ kind, amount, note }) =>
            Object.assign(document.createElement("li"), {
              textContent: words[kind] + " " + amount + " " + note,
            }),
          ),
        );
      };
      document.querySelector("form").addEventListener("submit", (event) => {
        event.preventDefault();
        const form = new FormData(event.target);
        const entry = {
          kind: event.submitter.value,
          amount: Number(form.get("amount")),
          note: form.get("note"),
        };
        event.target.reset();
        void show(
          fetch(api, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(entry),
          }),
        );
      });
      void show(fetch(api));
    </script>
  </body>
</html>
`;
};

const HANDLER = `import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";
export default {
  modules: {
    Workbench: {
      create({ use }) {
        return {
          api: {
            main: {
              async handle(req) {
                const state = (use.host.getState() ?? {}) as { entries?: unknown[] };
                let entries = state.entries ?? [];
                if (req.method === "POST") {
                  entries = [...entries, req.body];
                  use.host.setState({ entries });
                }
                return { body: { entries } };
              },
            },
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;
`;

async function write(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(dir, rel);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(
      file,
      typeof content === "string" ? content : JSON.stringify(content, null, 2),
    );
  }
}

async function writeApp({ lang, version, budget }) {
  await write(path.resolve(APP), {
    "package.json": {
      name: APP,
      version: "1.0.0",
      description: "Keeps income and expenses.",
      type: "module",
      files: ["workbenches", "ifaces.json"],
    },
    // What `penguin plugin build` writes for a package that carries one workbench.
    "ifaces.json": {
      hash: "0".repeat(64),
      ifaces: {},
      types: {},
      modules: {
        MoneyBook: {
          name: "MoneyBook",
          kind: "component",
          requires: {},
          provides: {},
          contributes: {
            "PluginLibraryModule.workbenches": [
              { id: `${APP}.workbench`, name: APP, path: `workbenches/${APP}` },
            ],
          },
          children: [],
        },
      },
      plugin: { modules: ["MoneyBook"], replaces: [] },
    },
    [`workbenches/${APP}/package.json`]: {
      name: `${APP}-workbench`,
      version: "1.0.0",
      type: "module",
      penguin: {
        version,
        appCenter: { title: APP_WORDS.en.title, titleZh: APP_WORDS.zh.title },
        modules: [
          {
            name: "Workbench",
            requires: { host: { iface: "penguin#WorkbenchHost", from: "Host" } },
            provides: { main: "penguin#WorkbenchMain" },
            contributes: {
              "WebModule.sessionTabs": [
                {
                  id: `${APP}.main`,
                  key: "main",
                  title: APP_WORDS.en.title,
                  titleZh: APP_WORDS.zh.title,
                  renderer: { iframe: { src: "ui/index.html" } },
                },
              ],
            },
          },
        ],
      },
    },
    [`workbenches/${APP}/index.ts`]: HANDLER,
    [`workbenches/${APP}/ui/index.html`]: page(lang, budget),
  });
}

const install = () => post(`/agents/${agent}/plugins`, { names: [APP] });

/** One evaluation, a score for each case, in the scoreboard's own shape. */
async function appendEvaluation(benchmark, { tested, modelId, version, scores, title }) {
  const cases = (await fs.readdir(benchmark)).filter((name) => name.startsWith("CASE-")).sort();
  const mean = scores.reduce((sum, score) => sum + score, 0) / scores.length;
  const lines = [
    `  - time: ${new Date().toISOString()}`,
    `    agent_id: ${tested}`,
    `    version: ${version}`,
    `    provider: custom`,
    `    model_id: ${modelId}`,
    `    thinking_level: medium`,
    `    summary_title: ${JSON.stringify(title)}`,
    `    summary: ${JSON.stringify(title)}`,
    `    score: ${Number(mean.toFixed(2))}`,
    `    cost: null`,
    `    duration_ms: 1000`,
    `    cases:`,
    ...cases.flatMap((name, index) => [
      `      - case: ${name}`,
      `        score: ${scores[index]}`,
      `        cost: null`,
      `        duration_ms: 1000`,
      `        runs:`,
      `          - score: ${scores[index]}`,
      `            cost: null`,
      `            duration_ms: 1000`,
      `            session_id: session-${version}-${index}`,
    ]),
  ];
  const scoreboard = path.join(benchmark, "scoreboard.yaml");
  const known = await fs.readFile(scoreboard, "utf8");
  await fs.writeFile(
    scoreboard,
    `${known.replace(/^evaluations: \[\]\s*$/m, "evaluations:").trimEnd()}\n${lines.join("\n")}\n`,
  );
}

const stateOf = (tested) => path.join(path.dirname(agentDir), tested, "agent_state");

/** Adds the text to what the Agent reads before every task, as its next version. */
async function teach(tested, text, version) {
  await fs.appendFile(path.join(stateOf(tested), "AGENTS.md"), `\n${text}\n`);
  const config = path.join(stateOf(tested), "system_config.yaml");
  const known = await fs.readFile(config, "utf8");
  const line = `version: ${version}`;
  await fs.writeFile(
    config,
    /^version:/m.test(known) ? known.replace(/^version:.*$/m, line) : `${line}\n${known}`,
  );
}

const SUPPORT = { id: "shop_helper", benchmark: "shop-helper" };

async function buildSupport(document, modelId) {
  const zh = document.endsWith(".zh.md");
  const name = zh ? "小店客服" : "Shop Helper";
  const [, ...sections] = (await fs.readFile(document, "utf8")).split(/^## /m);
  const lessons = sections.slice(0, 3);
  const heading = (section) => section.slice(0, section.indexOf("\n")).trim();
  await post("/agents", { agentId: SUPPORT.id, name });
  await fs.writeFile(
    path.join(stateOf(SUPPORT.id), "AGENTS.md"),
    `# ${name}\n\n## ${sections.slice(3).join("## ")}`,
  );

  const benchmark = path.join(agentDir, "app", "data", "benchmark", SUPPORT.benchmark);
  await write(benchmark, {
    "benchmark_config.toml": [
      `id = "${SUPPORT.benchmark}"`,
      `title = "${name}"`,
      `status = "published"`,
      `runs = 1`,
      "",
      "[origin]",
      `kind = "agent"`,
      "",
    ].join("\n"),
    "scoreboard.yaml": "evaluations: []\n",
    ...Object.fromEntries(
      lessons.flatMap((section, index) => {
        const folder = `CASE-00${index + 1}-question`;
        return [
          [`${folder}/statement/README.md`, `# ${heading(section)}\n`],
          [`${folder}/rubric/README.md`, `- 100: ${section.split("\n- ")[1]}\n`],
        ];
      }),
    ),
  });

  // A round teaches one section of the document, and a case is right once its section is known.
  for (let known = 0; known <= lessons.length; known++) {
    const lesson = lessons[known - 1];
    if (lesson !== undefined) {
      await sleep(3_000);
      await teach(SUPPORT.id, `## ${lesson}`, known + 1);
    }
    await appendEvaluation(benchmark, {
      tested: SUPPORT.id,
      modelId,
      version: known + 1,
      scores: lessons.map((_, index) => (index < known ? 100 : 30)),
      title: lesson === undefined ? name : heading(lesson),
    });
  }
}

const run = promisify(execFile);
const browser = async (...command) => (await run("penguin", ["browser", ...command])).stdout;
/** What a script returned in the page: the value on the `return:` line. */
const inPage = async (script) => /^return: (.*)$/m.exec(await browser("exec", script))[1];

async function draw(picture) {
  const [prompt, reference] =
    picture === undefined
      ? ["The same hill at sunrise", []]
      : ["The same hill on a clear night, with the moon out", ["--ref", picture]];
  const { stdout } = await run("penguin", ["tools", "t2i", prompt, ...reference, "--json"]);
  const [file] = JSON.parse(stdout).files;
  if (picture === undefined) return `I drew ${file.name}.`;
  await fs.writeFile("note.md", `# What I changed\n\n${prompt}.\n`);
  return `I drew ${file.name} and wrote note.md about it.`;
}

async function fileReport(shop) {
  // Without a browser `status` prints the same answer and exits with an error.
  const status = await browser("status", "--json").catch((err) => {
    if (err.stdout) return err.stdout;
    throw err;
  });
  if (!JSON.parse(status).available) {
    return "I have no browser yet. Connect your Chrome in Settings, then ask again.";
  }
  await browser("open", shop);
  const amounts = JSON.parse(
    await inPage(
      "return JSON.stringify([...document.querySelectorAll('#orders:not([hidden]) td:last-child')].map((cell) => Number(cell.textContent)))",
    ),
  );
  if (amounts.length === 0) return "The shop asks for a sign-in. Sign in there, then ask again.";
  await browser("click", "a[href='#report']");
  await browser("type", String(amounts.length), "--selector", "[name=orders]");
  await browser(
    "type",
    String(amounts.reduce((sum, value) => sum + value, 0)),
    "--selector",
    "[name=total]",
  );
  await browser("click", "#report form button");
  const filed = await inPage(
    "return document.querySelector('#report ul').lastElementChild.textContent",
  );
  await browser("close");
  return `Filed the daily report: ${filed}.`;
}

/**
 * These actions go on in the background after the command has returned, as an Agent's subagents do:
 * its turn, and the workbench's task with it, is over before there is a score.
 */
const BACKGROUND = ["evaluate", "optimize", "build-support"];
if (BACKGROUND.includes(action) && !process.env.JOURNEY_IN_BACKGROUND) {
  spawn(process.execPath, process.argv.slice(1), {
    detached: true,
    stdio: "ignore",
    env: { ...process.env, JOURNEY_IN_BACKGROUND: "1" },
  }).unref();
  process.exit();
}
// Long enough for the person to look before there is anything to see.
if (BACKGROUND.includes(action)) await sleep(8_000);

if (action === "build-app") {
  await writeApp({ lang: args[0], version: "2026.12.22.1", budget: null });
  await post("/plugins/installed/link", { dir: path.resolve(APP), overwrite: true });
  await install();
} else if (action === "update-app") {
  await writeApp({ lang: args[0], version: "2026.12.22.2", budget: 2000 });
  await install();
} else if (action === "evaluate") {
  const [benchmark, modelId, tested] = args;
  await appendEvaluation(benchmark, {
    tested,
    modelId,
    version: 1,
    scores: [40],
    title: "First evaluation",
  });
} else if (action === "optimize") {
  const [benchmark, modelId, tested, rule] = args;
  await teach(tested, rule, 2);
  await appendEvaluation(benchmark, { tested, modelId, version: 2, scores: [100], title: rule });
} else if (action === "build-support") {
  await buildSupport(args[0], args[1]);
} else if (action === "draw") {
  console.log(`reply: ${await draw(args[0])}`);
} else if (action === "file-report") {
  console.log(`reply: ${await fileReport(args[0])}`);
} else {
  throw new Error(`unknown action: ${action}`);
}
console.log("done");
