/**
 * How it runs, told as five routes. Each is a handful of numbered steps in plain words, and says
 * for every step what in the drawing it marks (components/map/runs/plan.ts). What a step
 * has to add when it is opened, and the code each sentence was read from, stands in PARTS.
 */
import type { CodeRef, Text } from "../../../../docs/map/src/types";
import type { RouteName } from "./address";

const t = (zh: string, en: string): Text => ({ zh, en });

const at = (path: string, zh: string, en: string, symbol?: string): CodeRef => ({
  path,
  role: t(zh, en),
  ...(symbol ? { symbol } : {}),
});

/** The two computers of the drawing. The same program runs on both. */
export type Computer = "here" | "there";

/** What the drawing shows besides the computers and the Agent at work on each. */
export type RunBox = "page" | "clock" | "chat" | "model";

/** The three stations of the Agent's circle, in their order. */
export const LOOP = ["think", "act", "check"] as const;
export type Station = (typeof LOOP)[number];

/** A way in or out of an Agent. The model is asked and answers on one and the same line. */
export type RunLine =
  | `${"page" | "chat"}>${Computer}`
  | `${Computer}>${"page" | "chat"}`
  | "clock>here"
  | `model=${Computer}`;

/** Where in the drawing a step's number stands. */
export type Spot = { box: RunBox } | { line: RunLine } | { station: Station };

/** Where a step happens, in the words of the list. */
export type Where = "phone" | "here" | "there" | "model";

export interface RunStep {
  /** Unique within its route, and the name of its part. */
  id: keyof typeof PARTS;
  /** The part it takes, when it is not the one of its name. */
  part?: keyof typeof PARTS;
  title: Text;
  line: Text;
  where: Where;
  spot: Spot;
}

export interface RunRoute {
  id: RouteName;
  title: Text;
  /** The computer whose Agent does the work. */
  on: Computer;
  steps: readonly RunStep[];
  /** What to remember of it: the one sentence, and what goes with it. */
  gist: { main: Text; rest: Text };
  /** Lines it uses that carry no number of their own. */
  also?: readonly RunLine[];
}

interface Part {
  /** Markdown, shown when the step is opened. */
  more: Text;
  code: readonly CodeRef[];
  places: readonly string[];
}

const ACT = {
  code: [
    at(
      "library/session/src/runtime/approvals.ts",
      "要不要先问你",
      "Whether to ask you first",
      "makeApprove",
    ),
    at("packages/core/src/hooks/tool-hook.ts", "钩子先判断", "Hooks answer first"),
    at(
      "packages/core/src/internal/command-policy.ts",
      "安全策略",
      "The security policy",
      "withCommandPolicy",
    ),
    at("packages/core/src/environment/environment.ts", "执行工具", "Runs the tools", "Environment"),
  ],
  places: [
    "capabilities/chat/approvals",
    "capabilities/workspace",
    "capabilities/workspace/sandbox",
  ],
};

const PARTS = {
  write: {
    more: t(
      "同一时间，一个机器人只服务一段对话，所以消息总有唯一的去处。",
      "A bot serves one conversation at a time, so its messages have exactly one place to go.",
    ),
    code: [
      at(
        "library/messaging/src/account-holders.ts",
        "哪台电脑正在使用这个机器人",
        "Which computer has this bot switched on",
        "enabledAccounts",
      ),
    ],
    places: ["capabilities/world", "capabilities/world/binding"],
  },
  send: {
    more: t(
      "从桌面端、`penguin` 命令或你自己的程序发消息，走的是同一条路。\n\nAgent 正忙时，你可以选插话、排队或打断。",
      "The desktop app, the `penguin` command and your own program take the same way.\n\nIf the Agent is busy, you choose whether to steer it, to queue or to interrupt.",
    ),
    code: [
      at(
        "packages/server/src/http/routes/sessions.ts",
        "收下页面发来的消息",
        "Takes the message from the page",
        "POST /api/sessions/:sessionId/tasks",
      ),
      at("packages/server/src/amsp/routes.ts", "Agent API", "The Agent API"),
      at(
        "library/cli/src/connection.ts",
        "CLI 连接或启动服务器",
        "The CLI connects to a server or starts one",
      ),
      at(
        "library/platform/src/session-manager.ts",
        "让 Agent 开始工作",
        "Sets the Agent to work",
        "SessionManager",
      ),
    ],
    places: ["capabilities/chat", "entrances"],
  },
  fetch: {
    more: t(
      "机器人是绑在一段对话上的，绑定存在这段对话所在的电脑上。所以由那台电脑自己连着聊天软件，不需要公网地址。",
      "A bot is tied to a conversation, and the computer that holds the conversation keeps that tie. So that computer itself stays connected to the chat app, and needs no public address.",
    ),
    code: [
      at(
        "library/messaging/src/bridge.ts",
        "启动时连上每个已启用的机器人",
        "Connects every bot that is switched on",
        "MessagingBridge",
      ),
      at("library/messaging/src/feishu-connector.ts", "飞书的长连接", "Feishu's long connection"),
    ],
    places: ["capabilities/world", "capabilities/world/inbound"],
  },
  forward: {
    more: t(
      "两台电脑之间是一条 SSH 连接，那台机器不用另开端口，运行的也是同一版本的 PenguinHarness。模型和你填的密钥、安全策略、插件表会送过去；Agent 不会，每台机器有自己的 Agent。\n\n只有管理员能使用远程机器。",
      "An SSH connection joins the two computers. The other machine opens no further port and runs the same version of PenguinHarness. The models with the keys you entered, the security policy and the list of plugins are sent over. Agents are not: every machine has its own.\n\nRemote machines are for admins only.",
    ),
    code: [
      at(
        "library/machine/src/session-forward.ts",
        "找到对话所在的机器并转发",
        "Finds the machine that holds the conversation",
        "SessionForward",
      ),
      at(
        "library/machine/src/transport/connection.ts",
        "每台机器一条 SSH 连接",
        "One SSH connection for each machine",
      ),
      at("library/machine/src/models-sync.ts", "送去模型和密钥", "Sends the models and their keys"),
    ],
    places: ["capabilities/machines", "capabilities/machines/sessions"],
  },
  plan: {
    more: t(
      "每个定时任务是 `schedule/` 里的一个小文件，你可以在页面上写，也可以让 Agent 替你写。可以接着同一段对话，也可以每次新开一段。",
      "Each one is a small file in `schedule/`. You write it on the page, or let the Agent write it for you. It can go on in one conversation or open a new one every time.",
    ),
    code: [
      at(
        "library/platform/src/scheduler.ts",
        "读取定时任务",
        "Reads what is scheduled",
        "Scheduler",
      ),
    ],
    places: ["capabilities/trigger", "capabilities/trigger/target"],
  },
  clock: {
    more: t(
      "Agent 在哪台电脑上，就由那台电脑看时间。对话正忙时，等它空下来再开始。",
      "The computer the Agent lives on keeps the time. If the conversation is busy, it waits until it is free.",
    ),
    code: [
      at(
        "library/platform/src/scheduler.ts",
        "检查时间并触发",
        "Checks the clock and starts it",
        "Scheduler",
      ),
    ],
    places: ["capabilities/trigger", "capabilities/trigger/busy"],
  },
  think: {
    more: t(
      "发给模型的还有：Agent 的要求、记忆、可用的 Skill 和工具。它们在一段上下文开始时读入，所以改了设置，要到下一段上下文才生效。\n\n对话太长时，模型先写一份摘要，再带着摘要继续；完整的记录仍留在电脑上。网络中断或模型繁忙时，等一会儿再试。",
      "The Agent's instructions, its memory, its Skills and its tools are sent along. They are read when a context opens, so a changed setting counts from the next context on.\n\nWhen the conversation gets too long, the model writes a summary and goes on with that; the full record stays on the computer. If the line drops or the model is busy, the Agent waits and tries again.",
    ),
    code: [
      at(
        "packages/core/src/engine/context-engine.ts",
        "循环本身",
        "The loop itself",
        "ContextEngine",
      ),
      at("packages/core/src/llm/generative-model.ts", "发出请求", "Sends the request"),
      at("packages/core/src/agent.ts", "读取 Agent 的文件", "Reads the Agent's files", "Agent"),
      at(
        "packages/core/src/engine/compaction-rules.ts",
        "什么时候写摘要",
        "When a summary is due",
        "compactionTrigger",
      ),
    ],
    places: ["engine/task/request", "capabilities/model", "capabilities/session/compaction"],
  },
  act: {
    more: t(
      "新对话默认允许全部操作。你可以改成先问你：这时 Agent 停下来等，等多久都行。从聊天软件来的对话，会提醒你回到页面上处理。\n\nAgent 用的是运行 PenguinHarness 的那个系统账号。沙箱默认关闭，由管理员打开。",
      "A new conversation allows everything. You can have it ask you first; then the Agent stops and waits, for as long as it takes. In a chat app you get a reminder to answer on the page.\n\nThe Agent works with the system account PenguinHarness runs under. The sandbox is off until an admin turns it on.",
    ),
    ...ACT,
  },
  /** Acting with nobody there: what the clock starts. */
  alone: {
    more: t(
      "所以只交给它你放心让它自己做的事：它可以运行命令、改动文件。\n\n两种情况下它会停下来等你：定时任务接着你已有的一段对话，而那段对话设成了先问你；或者你打开了安全策略，让某些命令必须先问。\n\nAgent 用的是运行 PenguinHarness 的那个系统账号。沙箱默认关闭，由管理员打开。",
      "So give it only what you would let it do by itself: it can run commands and change files.\n\nIt stops and waits for you in two cases: the schedule goes on in a conversation you already have, and that one is set to ask first; or you turned on a security policy that has some commands ask.\n\nThe Agent works with the system account PenguinHarness runs under. The sandbox is off until an admin turns it on.",
    ),
    ...ACT,
  },
  check: {
    more: t(
      "失败和被你拒绝的操作也是结果，模型会看到，可以换一种做法。你中途插的话也在这时送到。",
      "A failure, or something you refused, is a result too: the model sees it and can try another way. What you say in the middle of the work arrives here as well.",
    ),
    code: [
      at(
        "packages/core/src/engine/context-engine.ts",
        "决定继续还是结束",
        "Decides whether to go on or stop",
        "ContextEngine",
      ),
    ],
    places: ["engine/task/tools", "engine/task"],
  },
  show: {
    more: t(
      "每一步发生时就记在 Agent 所在的电脑上（`traces/`）。所以关掉页面它照样继续，重启以后对话也还在。\n\n同时开几个页面，看到的都一样；断线重连后，接着上次收到的地方继续。",
      "Every step is written down as it happens, on the computer the Agent works on (`traces/`). So the work goes on when you close the page, and the conversation is still there after a restart.\n\nSeveral open pages all show the same. After a dropped connection, a page goes on from the last piece it received.",
    ),
    code: [
      at(
        "library/session/src/runtime/channel.ts",
        "发给每个打开的页面，断线后接着发",
        "Sends to every open page, and goes on after a dropped connection",
        "Channel",
      ),
      at("packages/core/src/trace/writer.ts", "逐行记录", "Writes line by line", "Writer"),
      at("packages/core/src/trace/resume.ts", "从记录恢复对话", "Restores a conversation"),
    ],
    places: ["capabilities/chat", "capabilities/session", "capabilities/session/trace"],
  },
  answer: {
    more: t(
      "回答里提到的、这次做出或改过的文件随后送到，最多五个。也可以设成只发最后一条回答。",
      "Files that the answer mentions and this run made or changed follow it, at most five. You can also choose to get the last answer only.",
    ),
    code: [
      at("library/messaging/src/bridge.ts", "发回回答", "Passes the answers on", "MessagingBridge"),
      at(
        "library/messaging/src/reply-files.ts",
        "挑出回答里提到的文件",
        "Finds the files an answer mentions",
      ),
    ],
    places: ["capabilities/world", "capabilities/world/outbound"],
  },
} satisfies Record<string, Part>;

const ACTS: Record<Computer | "alone", Text> = {
  here: t(
    "在你的电脑上运行命令、读写文件。你也可以要求它先问你。",
    "It runs commands and works on files, on your computer. You can have it ask you first.",
  ),
  there: t(
    "在远程机器上运行命令、读写文件。你自己电脑里的文件不会动。",
    "It runs commands and changes files there. The files on your own computer stay as they are.",
  ),
  alone: t(
    "在你的电脑上运行命令、读写文件。没有人在场，所以它直接做，不先问你。",
    "It runs commands and works on files. Nobody is there, so it does the job without asking you first.",
  ),
};

/** Round the circle: the same three steps on every route, on the computer they happen on. */
const loop = (on: Computer, alone = false): RunStep[] => [
  {
    id: "think",
    title: t("AI 想一想", "The AI thinks"),
    line: t(
      "它把对话发给你选的 AI 模型，问下一步该做什么。",
      "It sends the conversation to the AI model you chose and asks what to do next.",
    ),
    where: "model",
    spot: { line: `model=${on}` },
  },
  {
    id: "act",
    title: t("AI 动手做", "The AI acts"),
    line: ACTS[alone ? "alone" : on],
    ...(alone ? { part: "alone" as const } : {}),
    where: on,
    spot: { station: "act" },
  },
  {
    id: "check",
    title: t("AI 看结果", "The AI checks"),
    line: t(
      "它看做得怎么样。没做完，就回到「想」，再动手，一圈接一圈。",
      "It looks at the result. Not finished? Then it goes back to thinking and acts once more.",
    ),
    where: on,
    spot: { station: "check" },
  },
];

export const RUN_ROUTES: readonly RunRoute[] = [
  {
    id: "page",
    title: t("在页面上说一句话", "Write on the page"),
    on: "here",
    also: ["page>here"],
    steps: [
      {
        id: "send",
        title: t("你说要做什么", "You say what you want"),
        line: t(
          "在页面里写一句话，发出去。用桌面端也一样。",
          "Write it on the page and send it. The desktop app works the same.",
        ),
        where: "here",
        spot: { box: "page" },
      },
      ...loop("here"),
      {
        id: "show",
        title: t("你看到回答", "You see the answer"),
        line: t(
          "每一步都实时显示在页面上，做完时给出回答。",
          "The page shows every step as it happens, and the answer at the end.",
        ),
        where: "here",
        spot: { line: "here>page" },
      },
    ],
    gist: {
      main: t(
        "页面可以关，电脑和应用要开着。",
        "You may close the page, not the app or the computer.",
      ),
      rest: t(
        "做事的是你电脑上的 PenguinHarness：桌面应用，或你用命令启动的程序。别退出它。",
        "PenguinHarness does the work on your computer: the desktop app, or the program you started by command. Do not quit it.",
      ),
    },
  },
  {
    id: "chat",
    title: t("从飞书发一条消息", "Write in Feishu"),
    on: "here",
    steps: [
      {
        id: "write",
        title: t("你给机器人发消息", "You write to a bot"),
        line: t(
          "机器人是你事先在飞书里建好的，在手机上给它发消息就行。Telegram、QQ、微信也可以。",
          "The bot is one you set up in Feishu for this. Write to it on your phone. Telegram, QQ and WeChat work too.",
        ),
        where: "phone",
        spot: { box: "chat" },
      },
      {
        id: "fetch",
        title: t("你的电脑收到它", "Your computer gets it"),
        line: t(
          "你的电脑一直连着飞书，自己把消息取回来，交给 AI。",
          "Your computer stays connected to Feishu, fetches the message itself and hands it to the AI.",
        ),
        where: "here",
        spot: { line: "chat>here" },
      },
      ...loop("here"),
      {
        id: "answer",
        title: t("回答发回飞书", "The answer goes back"),
        line: t(
          "你在手机上读到回答，它做好的文件也会送到。",
          "You read it on your phone, and the files it made for you arrive too.",
        ),
        where: "phone",
        spot: { line: "here>chat" },
      },
    ],
    gist: {
      main: t(
        "人不在电脑前也行，但电脑要开着。",
        "You can be anywhere, but your computer has to be on.",
      ),
      rest: t(
        "PenguinHarness 也要开着，只有页面可以关。",
        "PenguinHarness has to be running too. Only its page may be closed.",
      ),
    },
  },
  {
    id: "remote",
    title: t("让远程机器干活", "Use a remote machine"),
    on: "there",
    steps: [
      {
        id: "send",
        title: t("你说要做什么", "You say what you want"),
        line: t(
          "还是在自己的页面里，只是这段对话选了远程机器：你的另一台电脑，或一台服务器。",
          "On your own page, in a conversation set to a remote machine: another computer of yours, or a server.",
        ),
        where: "here",
        spot: { box: "page" },
      },
      {
        id: "forward",
        title: t("你的电脑转过去", "It is passed on"),
        line: t(
          "通过 SSH 加密连接，把这句话交给远程机器上的 AI。",
          "Over SSH, an encrypted connection, it reaches the AI on the remote machine.",
        ),
        where: "here",
        spot: { line: "page>there" },
      },
      ...loop("there"),
      {
        id: "show",
        title: t("你看到回答", "You see the answer"),
        line: t(
          "每一步沿同一条连接传回来，显示在你的页面上。",
          "Every step comes back over the same connection and shows on your page.",
        ),
        where: "here",
        spot: { line: "there>page" },
      },
    ],
    gist: {
      main: t(
        "交过去以后，你的电脑可以关。",
        "Once it is passed on, your own computer may be off.",
      ),
      rest: t(
        "远程机器要一直开着，它自己做完，文件也留在那里。要看回答，再打开你的电脑。",
        "The remote machine has to stay on: it finishes by itself and keeps the files. Turn yours on again to see the answer.",
      ),
    },
  },
  {
    id: "chat-remote",
    title: t("从飞书指挥远程机器", "Feishu to remote machine"),
    on: "there",
    steps: [
      {
        id: "write",
        title: t("你给机器人发消息", "You write to a bot"),
        line: t(
          "在手机上打开飞书。这个机器人接的是远程机器上的一段对话。",
          "Open Feishu on your phone. This bot belongs to a conversation on the remote machine.",
        ),
        where: "phone",
        spot: { box: "chat" },
      },
      {
        id: "fetch",
        title: t("远程机器收到它", "The machine gets it"),
        line: t(
          "远程机器自己连着飞书，直接把消息取回来，不经过你的电脑。",
          "It is connected to Feishu itself and fetches the message. Your computer is not on the way.",
        ),
        where: "there",
        spot: { line: "chat>there" },
      },
      ...loop("there"),
      {
        id: "answer",
        title: t("回答发回飞书", "The answer goes back"),
        line: t(
          "远程机器直接发出回答，你在手机上读到。",
          "The remote machine sends the answer itself, and you read it on your phone.",
        ),
        where: "phone",
        spot: { line: "there>chat" },
      },
    ],
    gist: {
      main: t("你的电脑关着也行。", "Your own computer may be off."),
      rest: t(
        "但远程机器要一直开着，PenguinHarness 也要在上面运行。",
        "But the remote machine has to stay on, with PenguinHarness running there.",
      ),
    },
  },
  {
    id: "clock",
    title: t("到点自动开始", "Start on a schedule"),
    on: "here",
    steps: [
      {
        id: "plan",
        title: t("你写下要它做什么", "You write what it should do"),
        line: t(
          "几点开始、让 AI 做什么，比如每天早上 8 点整理新闻。写一次就行。",
          "And when, such as a summary of the news every morning at eight. You write it only once.",
        ),
        where: "here",
        spot: { box: "clock" },
      },
      {
        id: "clock",
        title: t("时间到了", "The time comes"),
        line: t(
          "电脑自己把这件事交给 AI，不用你动手。",
          "The computer hands it to the AI by itself. There is nothing for you to do.",
        ),
        where: "here",
        spot: { line: "clock>here" },
      },
      ...loop("here", true),
      {
        id: "show",
        title: t("结果等着你", "The result waits for you"),
        line: t(
          "结果留在对话里，你有空时打开页面看。",
          "It stays in the conversation. Open the page when you have time.",
        ),
        where: "here",
        spot: { line: "here>page" },
      },
    ],
    gist: {
      main: t(
        "没有人在也会开始，但电脑要开着。",
        "It starts without you, but the computer has to be on.",
      ),
      rest: t(
        "PenguinHarness 也要开着。到点时没开，那一次就跳过。",
        "PenguinHarness has to be running too. If either is off at that time, that run is skipped.",
      ),
    },
  },
];

/** What the page's selection calls a step: `runs:<route>/<step>`. */
export const runKey = (route: string, step: string): string => `runs:${route}/${step}`;

/** Every step under that name, with what it has to add. */
export const RUN_ITEMS: Readonly<Record<string, Part & { title: Text; line: Text }>> =
  Object.fromEntries(
    RUN_ROUTES.flatMap((route) =>
      route.steps.map(({ id, part, title, line }) => [
        runKey(route.id, id),
        { title, line, ...PARTS[part ?? id] },
      ]),
    ),
  );

/** The route a chosen step belongs to; none for anything else the page has chosen. */
export const routeOf = (selected: string | null): RunRoute | undefined =>
  selected === null || !(selected in RUN_ITEMS)
    ? undefined
    : RUN_ROUTES.find(({ id }) => selected.startsWith(runKey(id, "")));

/** The lines a route uses: those its steps name, and its Agent's to the model. */
export const linesOf = (route: RunRoute): ReadonlySet<RunLine> =>
  new Set([
    ...route.steps.flatMap(({ spot }) => ("line" in spot ? [spot.line] : [])),
    ...(route.also ?? []),
    `model=${route.on}` as const,
  ]);

/** The boxes a route uses: the ends of its lines. */
export const boxesOf = (route: RunRoute): ReadonlySet<RunBox> =>
  new Set(
    [...linesOf(route)]
      .flatMap((line) => line.split(/[>=]/))
      .filter((end): end is RunBox => end !== "here" && end !== "there"),
  );
