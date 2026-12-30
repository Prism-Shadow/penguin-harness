import type { MapEdge, MapNodeInput, Text, Walk } from "../src/types";

/**
 * Scenarios: ways through the product that an Agent can walk. Each has the way in one sentence, the
 * components it passes, and a prompt that makes an Agent walk it, check every step and report the
 * three numbers. The numbers on the page come from scenario-results.json, never from here.
 */

const t = (zh: string, en: string): Text => ({ zh, en });

const doc = (page: string, zh: string, en: string) => ({
  label: t(zh, en),
  href: `/docs/${page}/`,
});

const route = (...components: string[]) =>
  components.map((component) => `capabilities/${component}`);

/** The steps in their order, between what every walk begins and ends with; `report` false: a step reports. */
const prompt = (zh: string[], en: string[], report = true): Text => ({
  zh: [
    "请走一遍下面这个 PenguinHarness 场景，并量出三个数。用 `penguin` 命令和你的 Skill 来做。只动你在这里新建的东西，不发布，也不给别人发消息。每一步都先检查再往下走；有一步没通过就记下来，最后的清理照做。",
    ...zh.map((step, at) => `${at + 1}. ${step}`),
    ...(report
      ? [
          `最后报告：${zh.length} 步里通过了几步、花了多少美元、从头到尾用了多少秒，以及没通过的原因。`,
        ]
      : []),
  ].join("\n"),
  en: [
    "Walk this PenguinHarness scenario and measure it. Work with the `penguin` command and your Skills. Touch only what you make here, publish nothing and write to nobody else. Check each step before the next; if one fails, note it and still do the clean-up.",
    ...en.map((step, at) => `${at + 1}. ${step}`),
    ...(report
      ? [
          `Report at the end: how many of the ${en.length} steps passed, the cost in USD, the seconds from start to finish, and why any step failed.`,
        ]
      : []),
  ].join("\n"),
});

/** How a walk removes an Agent it made; no command does it. */
const DELETE_AGENT =
  '`curl -X DELETE -H "Authorization: Bearer $PENGUIN_API_TOKEN" "$PENGUIN_API_URL/api/projects/$PENGUIN_PROJECT_ID/agents/<id>"`';

const scenario = (
  id: string,
  title: Text,
  line: Text,
  walk: Walk,
  more: Text,
  links: { label: Text; href: string }[],
): MapNodeInput => ({
  id: `scenarios/${id}`,
  parent: "scenarios",
  kind: "scenario",
  title,
  line,
  status: "shipped",
  weight: 1,
  walk,
  more,
  links,
});

export const nodes: MapNodeInput[] = [
  {
    id: "scenarios",
    parent: null,
    kind: "region",
    title: t("场景", "Scenarios"),
    line: t("先看需求：谁要用它，要解决什么。", "Start from the need: who wants it, and for what."),
    status: "shipped",
    weight: 1,
    stat: { label: t("个需求", "needs"), from: "count:scenarios" },
  },
  scenario(
    "many-apps",
    t("多个 Agent 应用，一处管理", "Many Agent apps, one place"),
    t("几个应用同时干活，一个窗口看全。", "Several apps at work, seen from one window."),
    {
      path: t(
        "新建两个各带一个应用的 Agent，同时向两边提问，在任务管理器里看到两边都在运行，读到两份回答，再看各花了多少钱。",
        "Create two Agents with an app each, ask both at once, see both running in the Task Manager, read both answers, then read what each Agent cost.",
      ),
      route: route("agent", "plugins", "app-center", "chat", "resources", "cost"),
      prompt: prompt(
        [
          "新建两个 Agent：`walk_support` 装插件 `penguin-support`，`walk_slides` 装插件 `use-bento-slides`。检查：两个应用都在应用中心的列表里，状态是 `ready`。",
          "同时向两个 Agent 各发一个要花些时间的请求，各开一段对话：请 `walk_support` 用 500 字讲茶的历史，请 `walk_slides` 用 500 字讲咖啡的历史。检查：趁它们在回答，读任务管理器的数据，两段对话都显示正在运行。",
          "读两份回答。检查：每份都答了自己的题目。",
          "按 Agent 查看今天的花费。检查：两个 Agent 的金额都大于 0。再用 `penguin cost --days 1 --by session` 把本次对话和它开的对话加起来，就是这一趟的花费。",
          `清理：用 ${DELETE_AGENT} 删掉这两个 Agent。检查：\`penguin agent ls\` 里不再有它们。`,
        ],
        [
          "Create two Agents: `walk_support` with the plugin `penguin-support`, `walk_slides` with the plugin `use-bento-slides`. Check: both apps are in the App Center's list and `ready`.",
          "Send both Agents a request that takes a while, at the same time and each in a conversation of its own: `walk_support` writes 500 words on the history of tea, `walk_slides` 500 words on the history of coffee. Check: while they write, the Task Manager's data shows both conversations running.",
          "Read both answers. Check: each is about its own subject.",
          "Read today's cost by Agent. Check: both Agents have an amount above 0. Then add up this conversation and those it started from `penguin cost --days 1 --by session`: that is the cost of the walk.",
          `Clean up: delete both Agents with ${DELETE_AGENT}. Check: \`penguin agent ls\` no longer has them.`,
        ],
      ),
      missing: t("对话没有花费上限", "no spending limit for a conversation"),
      test: "packages/web/e2e/journey-many-apps.spec.mjs",
    },
    t(
      "**谁需要**：客服、写作、数据各用一个 Agent 应用，不想来回切换的人。\n\n**怎么做到**：应用都在应用中心里打开，共用模型库里的密钥；任务管理器列出正在运行的对话，成本中心按 Agent 和模型算账。",
      "**Who needs it**: anyone with one Agent app for support, one for writing and one for data, who does not want to jump between them.\n\n**What carries it**: every app opens in the App Center and uses the keys in Models. The Task Manager lists what is running, and the Cost Center adds it up by Agent and by model.",
    ),
    [doc("web-app", "应用中心", "App Center")],
  ),
  scenario(
    "self-improving-agent",
    t("会自我改进的 Agent", "An Agent that improves itself"),
    t(
      "用领域任务打分，只留下得分更高的改动。",
      "Scored on your own tasks; only changes that raise the score stay.",
    ),
    {
      path: t(
        "新建一个 Agent，写几道有标准答案的题考它，把它不知道的规则写进它的 AGENTS.md，再考一遍，分数更高才保留改动。",
        "Create an Agent, test it with questions whose answers are known, write the rules it lacks into its AGENTS.md, test it again, and keep the change only if the score rose.",
      ),
      route: route("agent", "chat", "session", "agent", "cost"),
      prompt: prompt(
        [
          "新建一个 Agent `walk_sorter`，不装插件。检查：`penguin agent ls` 里有它。",
          "写六条简短的客户留言，各配一个标准答案。规则是：只回答 `billing`、`bug`、`other` 中的一个小写单词，别的都不写；带订单号的一律是 `billing`，哪怕在说故障；夸奖是 `other`。规则先不告诉这个 Agent。检查：六条留言至少用到两种答案，其中有一条是带订单号的故障。",
          "考前四条，后两条留着：每条开一段新对话，只问它「这条留言属于 billing、bug 还是 other？」并附上留言。逐字比对答案，记下几条全对。检查：得到四个答案和一个分数。",
          "把规则写进它的 `agent_state/AGENTS.md`，原文另存一份。用新对话再考同样四条，并加上留着的两条，这两条只考一次：答错也不再改规则重考，照实记下。只有四条的分数更高才保留改动，否则还原。检查：分数提高了，留着的两条也对。",
          "把结果存成当前文件夹里的 `scores.csv`，每条留言一行：`message,expected,before,after`，没考过的写 `-`。检查：有六行数据。",
          "用 `penguin cost --days 1 --by session` 把本次对话和它开的对话加起来，就是这一趟的花费。",
          `清理：用 ${DELETE_AGENT} 删掉这个 Agent。检查：\`penguin agent ls\` 里不再有它。`,
        ],
        [
          "Create an Agent `walk_sorter` without plugins. Check: `penguin agent ls` has it.",
          "Write six short customer messages, each with its right answer by these rules: answer with one lower-case word, `billing`, `bug` or `other`, and nothing else; a message with an order number is always `billing`, even when it reports a fault; praise is `other`. Do not tell the Agent the rules yet. Check: the six use at least two of the answers, and one is a fault with an order number.",
          'Test it on the first four and keep two aside: a new conversation for each, asking only "Is this message billing, bug or other?" with the message. Compare the answers letter by letter and count the right ones. Check: you have four answers and a score.',
          "Write the rules into its `agent_state/AGENTS.md` and keep a copy of the old text. Test the same four again in new conversations, and the two kept aside, those only once: if one is wrong, do not mend the rules and ask again, but report it. Keep the change only if the score of the four rose; else put the old text back. Check: the score rose, and the two kept aside are right.",
          "Save the result as `scores.csv` in the current folder, a row for each message: `message,expected,before,after`, with `-` where it was not asked. Check: it has six rows of data.",
          "Add up this conversation and those it started from `penguin cost --days 1 --by session`: that is the cost of the walk.",
          `Clean up: delete the Agent with ${DELETE_AGENT}. Check: \`penguin agent ls\` no longer has it.`,
        ],
      ),
      missing: t("题目好不好，要懂行的人判断", "a person has to judge the test itself"),
      test: "packages/web/e2e/journey-rsi.spec.mjs",
    },
    t(
      "**谁需要**：Agent 能用但不够好，又说不清该改哪里的人。\n\n**怎么做到**：自进化工作台把你的任务写成考题，另一个 Agent 负责打分，再由优化方法修改 Agent State。每个版本都有快照，每个分数都能查到对应的 Trace。\n\n**现在还做不到**：题目出得好不好，仍然要懂业务的人来判断。",
      "**Who needs it**: anyone whose Agent works but not well enough, and who cannot say what to change.\n\n**What carries it**: the Self-Evolution Workbench turns your tasks into a test. A separate Agent does the scoring and a method edits the Agent State. Each version has a snapshot, and each score leads to its Trace.\n\n**Not possible yet**: judging whether the test itself is a good one. That still takes a person who knows the work.",
    ),
    [
      doc("self-improvement", "自我改进", "Self-improvement"),
      doc("self-evolution-workbench", "自进化工作台", "Self-Evolution Workbench"),
    ],
  ),
  scenario(
    "plugin-app",
    t("一句话做出应用", "An app from one sentence"),
    t(
      "说出需求，边用边改，满意后发布成插件。",
      "Describe it, change it while you use it, then publish it as a plugin.",
    ),
    {
      path: t(
        "新建一个 Agent，用一句话让它做个支出簿，在应用中心找到它，记一笔账，再让它加上每月合计，看到合计而那笔账还在。",
        "Create an Agent, ask it in one sentence for an expense log, find the app in the App Center, save an entry, ask for a monthly total, and see it with the entry still there.",
      ),
      route: route("agent", "chat", "plugins", "app-center", "chat", "app-center"),
      prompt: prompt(
        [
          "新建一个 Agent `walk_builder`，装插件 `agent-development`。检查：`penguin agent ls` 里有它。",
          "用 `penguin run` 只发给它这一句：「给应用中心做一个支出簿应用，名字叫 walk-expenses，装在你自己身上，可以添加和列出支出（日期、名称、金额），做完告诉我添加和列出的接口地址。」检查：应用出现在应用中心的列表里，状态是 `ready`。",
          "用它给的接口添加一笔支出：今天，Lunch，12.50。检查：列出的支出里有这一笔。",
          "在同一段对话里再说一句：「列出支出时，再给出每个月的合计。」检查：应用仍是 `ready`，本月合计是 12.50，Lunch 那笔还在。",
          "用 `penguin cost --days 1 --by session` 把本次对话和它开的对话加起来，就是这一趟的花费。",
          `清理：用 ${DELETE_AGENT} 删掉这个 Agent，再用 \`penguin plugin remove walk-expenses\` 把插件从服务器上移除，并删掉文件夹 \`walk-expenses\`。检查：\`penguin agent ls\` 和 \`penguin plugin list\` 里都不再有它们。`,
        ],
        [
          "Create an Agent `walk_builder` with the plugin `agent-development`. Check: `penguin agent ls` has it.",
          'Send it only this sentence with `penguin run`: "Make an expense log app for the App Center, called walk-expenses and installed on yourself, that adds and lists expenses (date, name, amount), and tell me the addresses for adding and listing." Check: the app is in the App Center\'s list and `ready`.',
          "Add an expense through the address it gave: today, Lunch, 12.50. Check: the list has it.",
          'In the same conversation, send one more sentence: "Also give the total of each month when you list the expenses." Check: the app is still `ready`, this month\'s total is 12.50, and Lunch is still there.',
          "Add up this conversation and those it started from `penguin cost --days 1 --by session`: that is the cost of the walk.",
          `Clean up: delete the Agent with ${DELETE_AGENT}, then take the plugin off the server with \`penguin plugin remove walk-expenses\` and delete the folder \`walk-expenses\`. Check: \`penguin agent ls\` and \`penguin plugin list\` no longer have them.`,
        ],
      ),
      missing: t("公开发布要提 PR 等审核", "publishing takes a reviewed pull request"),
      test: "packages/web/e2e/journey-one-sentence-app.spec.mjs",
    },
    t(
      "**谁需要**：想要一个小工具，但不想等排期、也不会写代码的人。\n\n**怎么做到**：Agent 把应用写成工作台，在对话旁直接打开。提一个修改意见，页面当场换新，数据不丢，不满意就退回上一版。\n\n**现在还做不到**：发布到公开市场要向索引仓库提交，由人审核，不是一键完成。",
      "**Who needs it**: someone who wants a small tool without waiting for a developer or writing code.\n\n**What carries it**: the Agent writes the app as a workbench and it opens beside the chat. Ask for a change and the page is replaced on the spot with your data kept, or go back a version.\n\n**Not possible yet**: publishing in one click. The public market takes a submission to the index repository, and a person reviews it.",
    ),
    [doc("skills", "工作台插件", "Workbench plugins"), doc("web-app", "应用中心", "App Center")],
  ),
  scenario(
    "robots",
    t("多模态机器人", "Multimodal robots"),
    t(
      "在聊天软件里看图、做事、回传文件的助手。",
      "An assistant in your chat app that takes a picture and sends work back.",
    ),
    {
      path: t(
        "连好聊天机器人后发一张图：Agent 看图，照着画一张新图，连同一份说明发回聊天软件，再由定时任务让它主动开口。",
        "With a chat bot connected, send it a picture: the Agent looks at it, draws a new one from it, sends the drawing and a note back, and a scheduled task makes it write first.",
      ),
      route: route("world", "chat", "multimodal", "world", "trigger", "world"),
      prompt: prompt(
        [
          "这段话要由人在聊天软件里发给机器人，并附一张图。先看这段对话的远程控制状态。检查：机器人已连接。没有连接就停下，告诉我怎样连（在侧栏右键这段对话，选「远程控制」）。",
          "看我发来的图。检查：你能说出图里有什么。",
          "用 `penguin tools t2i` 以这张图为参考（`--ref`），画出同一个地方的夜景。检查：新图存在当前文件夹里，而且不是空文件。",
          "写一份 `walk-note.md`，两句话：原图里有什么，新图改了什么。检查：文件在。",
          "给这段对话加一个两分钟后只跑一次的定时任务 `walk-report`，内容是：报告前五步通过了几步、没通过的原因、花费（`penguin cost --days 1 --by session` 里本对话的金额）和从开始到现在的秒数，开始时间直接写进内容里。检查：任务状态是 `active`。",
          "现在就回复，写上新图和 `walk-note.md` 的文件名，它们会随回复发到聊天软件里。最后一项检查由我来做：两分钟后，机器人主动发来报告。",
        ],
        [
          "A person sends this to the bot from the chat app, with a picture. First read the state of Remote control for this conversation. Check: the bot is connected. If not, stop and tell me how to connect one (right-click this conversation in the sidebar, then Remote control).",
          "Look at the picture I sent. Check: you can say what is in it.",
          "Draw the same place at night with `penguin tools t2i`, with my picture as the reference (`--ref`). Check: the new picture is in the current folder and is not empty.",
          "Write `walk-note.md`, two sentences: what my picture shows, and what the new one changes. Check: the file is there.",
          "Add a scheduled task `walk-report` to this conversation that runs once, two minutes from now. Its text: report how many of steps 1 to 5 passed, why any failed, the cost (this conversation in `penguin cost --days 1 --by session`) and the seconds since the start, with the start time written into it. Check: its status is `active`.",
          "Reply now, naming the new picture and `walk-note.md`: both go to the chat app with the reply. The last check is mine: in two minutes the bot writes first, with the report.",
        ],
        false,
      ),
      missing: t("飞书和 Telegram 收不了语音", "no voice messages in Feishu and Telegram"),
      test: "packages/web/e2e/journey-chat-robot.spec.mjs",
    },
    t(
      "**谁需要**：不想打开新软件的团队，和手边只有手机的人。\n\n**怎么做到**：消息渠道把机器人接到一段对话；模型看图，多模态工具负责画图和配音；定时任务让它主动发消息。\n\n**现在还做不到**：飞书和 Telegram 的语音、所有渠道的视频，以及实时通话。需要审批的操作也不能在聊天软件里点同意。管理员不在其中的 Project 里，Agent 还不能画图。",
      "**Who needs it**: a team that will not open one more app, and anyone with only a phone at hand.\n\n**What carries it**: World connects a bot to a conversation. The model reads the picture, the multimodal tools make images and speech, and a schedule lets it write first.\n\n**Not possible yet**: voice messages in Feishu and Telegram, watching a video, and live calls. A call that needs approval cannot be approved from the chat app either. In a Project the administrator is not in, the Agent cannot draw yet.",
    ),
    [doc("remote-control", "远程控制", "Remote control")],
  ),
  scenario(
    "browser-operations",
    t("无人值守的网页操作", "Hands-off web operations"),
    t(
      "用你登录好的账号，到点完成重复的网页工作。",
      "Repeated web chores, done on time in the accounts you signed in to.",
    ),
    {
      path: t(
        "在你登录好的浏览器里读出今天的订单，算出合计，填进日报表单并提交，读回已提交的那一行，再由定时任务自己做一遍。",
        "In the browser you signed in with, read today's orders, add them up, file the total in the report form, read the filed line back, and let a scheduled task do it again by itself.",
      ),
      route: route("browser", "chat", "browser", "trigger", "browser", "cost"),
      prompt: prompt(
        [
          "看浏览器状态。检查：可用。不可用就停下，告诉我要连接什么。",
          "网站是我写在最后的地址。我没写的话，就在当前文件夹写一个练习网站并启动它：`/orders` 列出三笔订单金额，`/report` 有一个填订单数和合计的表单，并列出已提交的日报。检查：订单页能打开。如果要登录，请我去浏览器里登录，不要自己输密码。",
          "读出订单，算出笔数和合计，填进日报表单，提交一次。检查：日报页多了一行，数字和你算的一样。",
          "加一个每天运行、第一次现在就跑的定时任务 `walk-daily`（`--start-at now --period 1d`），在新对话里做同样的事。两段对话共用浏览器，所以先关掉你的标签页，等那段对话做完再看。检查：三分钟内日报页又多了一行，数字和那时的订单一致。",
          "清理：删掉这个定时任务，关掉你打开的标签页，停掉练习网站。检查：`penguin schedule ls` 里不再有它。",
          "用 `penguin cost --days 1 --by session` 把本次对话和定时任务的对话加起来，就是这一趟的花费。",
        ],
        [
          "Read the state of the browser. Check: it is available. If not, stop and tell me what to connect.",
          "The site is the address I give at the end. If I gave none, write a practice site in the current folder and start it: `/orders` lists the totals of three orders, `/report` has a form for the number of orders and their total and lists the reports filed. Check: the orders page opens. If it asks for a sign-in, ask me to sign in in the browser; do not type a password yourself.",
          "Read the orders, work out their number and total, fill in the report form and send it once. Check: the report page has one new line with your numbers.",
          "Add a daily scheduled task `walk-daily` whose first run is now (`--start-at now --period 1d`) and which does the same in a new conversation. Both conversations share the browser, so close your tab first and look again only when the other has finished. Check: within three minutes the report page has another line, with the numbers of the orders at that time.",
          "Clean up: remove the scheduled task, close the tabs you opened and stop the practice site. Check: `penguin schedule ls` no longer has it.",
          "Add up this conversation and the scheduled one from `penguin cost --days 1 --by session`: that is the cost of the walk.",
        ],
      ),
      missing: t("登录过期要你重新登录", "you renew an expired sign-in yourself"),
      test: "packages/web/e2e/journey-web-operations.spec.mjs",
    },
    t(
      "**谁需要**：每天在几个后台之间抄数据、发内容、查状态的人。\n\n**怎么做到**：浏览器里你先登录一次，Agent 用同一个账号操作；定时任务每天启动它；结果发回聊天软件。\n\n**现在还做不到**：登录过期或遇到验证码时，Agent 会停下来等你。电脑和服务都要保持运行，错过的时间不会补跑。",
      "**Who needs it**: anyone who copies numbers, posts updates or checks a status in several back offices every day.\n\n**What carries it**: you sign in once in the browser and the Agent works in that account. A schedule starts it each day and the result goes to your chat app.\n\n**Not possible yet**: getting past an expired sign-in or a captcha; the Agent stops and waits for you. The computer and the server have to be on, and a missed time is not made up.",
    ),
    [
      doc("builtin-browser", "内置浏览器", "Built-in browser"),
      doc("schedules", "定时任务", "Scheduled tasks"),
    ],
  ),
];

const uses = (scene: string, ...capabilities: string[]): MapEdge[] =>
  capabilities.map((to) => ({
    from: `scenarios/${scene}`,
    to: `capabilities/${to}`,
    kind: "uses" as const,
  }));

export const edges: MapEdge[] = [
  ...uses("many-apps", "app-center", "model", "resources", "cost"),
  ...uses("robots", "world", "chat", "model", "multimodal", "trigger"),
  ...uses("self-improving-agent", "agent", "session", "plugins", "cost"),
  ...uses("plugin-app", "chat", "plugins", "agent"),
  ...uses("browser-operations", "browser", "chat", "trigger", "world"),
];
