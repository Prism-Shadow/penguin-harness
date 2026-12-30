/**
 * What the scripted Agent of the journey specs does in its shell: the file and server work a real
 * model does for the journeys, without the model. mock-llm.mjs answers their requests with a
 * command that runs this script in the conversation's Workspace, so everything around the model is
 * real — the shell tool, the server the Agent finds in its environment, the plugin library, the
 * workbench host.
 *
 *   build-app                          write a plugin package with one workbench into the
 *                                      Workspace, link it into the server and install it on the
 *                                      current Agent, as the penguin-plugin Skill says to
 *   update-app                         edit that package and install it again
 *   evaluate <benchmark dir> <model>   append the tested Agent's first evaluation
 *   optimize <benchmark dir> <model>   change the tested Agent and append its better evaluation
 *   draw [<picture>]                   have the Project's image model draw, from the picture when
 *                                      there is one, and then write down what changed
 *   file-report <shop>                 add up the practice shop's orders and file the report there
 *
 * The last two work through `penguin`, as the multimodal-tools and browser-automation Skills say
 * to, and print the sentence the Agent answers with as `reply: …`.
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const APP = "expense-log";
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

const page = (budget) => `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Expense log</title></head>
  <body>
    <h1>Expense log</h1>
    ${budget ? "<p>Monthly budget: 500</p>" : ""}
    <form><input aria-label="Expense"><button>Add</button></form>
    <ul></ul>
    <script type="module">
      const api = new URL("../api/expenses", location.href);
      const list = document.querySelector("ul");
      const show = async (answer) => {
        const { expenses } = await (await answer).json();
        list.replaceChildren(
          ...expenses.map((text) => Object.assign(document.createElement("li"), { textContent: text })),
        );
      };
      document.querySelector("form").addEventListener("submit", (event) => {
        event.preventDefault();
        const input = document.querySelector("input");
        void show(
          fetch(api, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text: input.value }),
          }),
        );
        input.value = "";
      });
      void show(fetch(api));
    </script>
  </body>
</html>
`;

const HANDLER = `import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";
export default {
  modules: {
    Workbench: {
      create({ use }) {
        return {
          api: {
            main: {
              async handle(req) {
                const state = (use.host.getState() ?? {}) as { expenses?: string[] };
                let expenses = state.expenses ?? [];
                if (req.method === "POST") {
                  expenses = [...expenses, (req.body as { text: string }).text];
                  use.host.setState({ expenses });
                }
                return { body: { expenses } };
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

async function writeApp({ version, budget }) {
  await write(path.resolve(APP), {
    "package.json": {
      name: APP,
      version: "1.0.0",
      description: "Logs expenses.",
      type: "module",
      files: ["workbenches", "ifaces.json"],
    },
    // What `penguin plugin build` writes for a package that carries one workbench.
    "ifaces.json": {
      hash: "0".repeat(64),
      ifaces: {},
      types: {},
      modules: {
        ExpenseLog: {
          name: "ExpenseLog",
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
      plugin: { modules: ["ExpenseLog"], replaces: [] },
    },
    [`workbenches/${APP}/package.json`]: {
      name: `${APP}-workbench`,
      version: "1.0.0",
      type: "module",
      penguin: {
        version,
        appCenter: { title: "Expense log", titleZh: "支出簿" },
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
                  title: "Expense log",
                  titleZh: "支出簿",
                  renderer: { iframe: { src: "ui/index.html" } },
                },
              ],
            },
          },
        ],
      },
    },
    [`workbenches/${APP}/index.ts`]: HANDLER,
    [`workbenches/${APP}/ui/index.html`]: page(budget),
  });
}

const install = () => post(`/agents/${agent}/plugins`, { names: [APP] });

/** One evaluation of both Cases, in the scoreboard's own shape. */
async function appendEvaluation(benchmark, modelId, { version, scores, title }) {
  const cases = (await fs.readdir(benchmark)).filter((name) => name.startsWith("CASE-")).sort();
  const mean = scores.reduce((sum, score) => sum + score, 0) / scores.length;
  const lines = [
    `  - time: ${new Date().toISOString()}`,
    `    agent_id: ${agent}`,
    `    version: ${version}`,
    `    provider: custom`,
    `    model_id: ${modelId}`,
    `    thinking_level: medium`,
    `    summary_title: ${title}`,
    `    summary: ${title}`,
    `    score: ${mean}`,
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
  await fs.appendFile(path.join(benchmark, "scoreboard.yaml"), `${lines.join("\n")}\n`);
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

if (action === "build-app") {
  await writeApp({ version: "2026.12.22.1", budget: false });
  await post("/plugins/installed/link", { dir: path.resolve(APP), overwrite: true });
  await install();
} else if (action === "update-app") {
  await writeApp({ version: "2026.12.22.2", budget: true });
  await install();
} else if (action === "evaluate") {
  const [benchmark, model] = args;
  await appendEvaluation(benchmark, model, {
    version: 1,
    scores: [40, 60],
    title: "First evaluation",
  });
} else if (action === "optimize") {
  const [benchmark, model] = args;
  await fs.appendFile(
    path.join(agentDir, "agent_state", "AGENTS.md"),
    "\nCheck every file you wrote against the request.\n",
  );
  await appendEvaluation(benchmark, model, { version: 2, scores: [80, 90], title: "Checks files" });
} else if (action === "draw") {
  console.log(`reply: ${await draw(args[0])}`);
} else if (action === "file-report") {
  console.log(`reply: ${await fileReport(args[0])}`);
} else {
  throw new Error(`unknown action: ${action}`);
}
console.log("done");
