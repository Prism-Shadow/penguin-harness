/**
 * How PenguinHarness runs, as one drawing: the ways in, the Agent loop, a remote machine and the
 * chat apps. The drawing shows two computers with the same server on each; a conversation belongs
 * to one of them, and its loop, tools and files are there. Every step names the code it was read
 * from.
 */
import type { CodeRef, Text } from "../../../../docs/map/src/types";

const t = (zh: string, en: string): Text => ({ zh, en });

const at = (path: string, zh: string, en: string, symbol?: string): CodeRef => ({
  path,
  role: t(zh, en),
  ...(symbol ? { symbol } : {}),
});

/** What the drawing writes in a box. `place` is the place on the map the box opens. */
export interface RunBox {
  place: string;
  title: Text;
  note?: Text;
}

/** Drawn once: people, and what lies on the internet. */
export const SHARED_BOXES = {
  page: { place: "entrances/web", title: t("页面", "Page") },
  desktop: { place: "entrances/desktop", title: t("桌面端", "Desktop") },
  cli: { place: "entrances/cli", title: t("CLI", "CLI") },
  program: { place: "entrances/api", title: t("你的程序", "Your program") },
  app: {
    place: "entrances/messaging",
    title: t("聊天软件", "Chat app"),
    note: t("在你的手机上", "on your phone"),
  },
  platform: {
    place: "capabilities/world/channels",
    title: t("聊天平台", "Chat platform"),
    note: t("飞书、Telegram、QQ、微信", "Feishu, Telegram, QQ, WeChat"),
  },
  model: {
    place: "capabilities/model",
    title: t("模型服务", "Model service"),
    note: t("你选的供应商", "the provider you chose"),
  },
} satisfies Record<string, RunBox>;

/** Drawn twice, once on each computer: it is the same server. */
export const COMPUTER_BOXES = {
  server: { place: "engine/server", title: t("服务器", "Server") },
  context: { place: "engine/task/message", title: t("上下文", "Context") },
  approval: { place: "engine/task/approval", title: t("审批", "Approval") },
  tools: { place: "engine/task/tools", title: t("工具", "Tools") },
  compaction: { place: "capabilities/session/compaction", title: t("压缩", "Compaction") },
  schedule: {
    place: "capabilities/trigger",
    title: t("schedule/", "schedule/"),
    note: t("定时任务", "tasks by the clock"),
  },
  state: {
    place: "engine/disk/agent-state",
    title: t("agent_state/", "agent_state/"),
    note: t("要求、Skill、记忆", "prompt, Skills, memory"),
  },
  traces: {
    place: "engine/disk/traces",
    title: t("traces/", "traces/"),
    note: t("每一步的记录", "every step, on disk"),
  },
} satisfies Record<string, RunBox>;

/** The two computers, and the frame inside each that holds the loop. */
export const COMPUTERS = {
  here: {
    place: "engine/server",
    title: t("你的电脑", "Your computer"),
  },
  there: {
    place: "capabilities/machines",
    title: t("远程机器", "Remote machine"),
  },
} satisfies Record<string, RunBox>;
export const SESSION: RunBox = {
  place: "capabilities/session",
  title: t("Session", "Session"),
  note: t("循环，直到模型不再调用工具", "loops until the model calls no tool"),
};

export type Computer = keyof typeof COMPUTERS;
export type SharedBox = keyof typeof SHARED_BOXES | "ways";
export type ComputerBox = keyof typeof COMPUTER_BOXES | "session";
/** One box of the drawing: what is drawn twice says on which computer. */
export type BoxId = SharedBox | `${ComputerBox}@${Computer}`;

export interface RunStep {
  id: string;
  title: Text;
  /** One plain sentence. */
  line: Text;
  /** Markdown, for the detail panel. */
  more?: Text;
  code: readonly CodeRef[];
  /** The places on the map it is about. */
  places: readonly string[];
  /** Its arrows: ends that are drawn twice belong to the computer in `on`. */
  arrows: readonly RunArrow[];
}

export interface RunArrow {
  from: SharedBox | ComputerBox;
  to: SharedBox | ComputerBox;
  /** `each`: the same arrow on both computers. `across`: from the one computer to the other. */
  on: Computer | "each" | "across";
}

/** In the order a message meets them; a step's number is its place in this list, from 1. */
export const RUN_STEPS: readonly RunStep[] = [
  {
    id: "send",
    title: t("你发出消息", "You send a message"),
    line: t(
      "页面、桌面端、CLI 和你的程序都把消息交给你电脑上的服务器。",
      "The page, the desktop app, the CLI and your program all hand the message to the server on your computer.",
    ),
    more: t(
      "你的程序走 Agent API。用 SDK 则不同：它把循环直接放进你的程序，不需要服务器。\n\n没有服务器在运行时，桌面端和 CLI 会自己启动一个。",
      "Your program uses the Agent API. The SDK is different: it puts the loop inside your own program and needs no server.\n\nIf no server is running, the desktop app and the CLI start one.",
    ),
    code: [
      at(
        "packages/server/src/http/routes/sessions.ts",
        "POST /api/sessions/:sessionId/tasks",
        "POST /api/sessions/:sessionId/tasks",
      ),
      at("packages/server/src/amsp/routes.ts", "Agent API", "The Agent API"),
      at(
        "library/cli/src/connection.ts",
        "CLI 连接或启动服务器",
        "The CLI connects to a server or starts one",
      ),
    ],
    places: ["capabilities/chat", "entrances"],
    arrows: [{ from: "ways", to: "server", on: "here" }],
  },
  {
    id: "write",
    title: t("你在聊天软件里发消息", "You write in a chat app"),
    line: t(
      "你给机器人发消息，消息先到聊天平台。",
      "You write to the bot, and the message first reaches the chat platform.",
    ),
    more: t(
      "一个机器人账号同一时间只服务一段对话，所以平台上的消息总有唯一的去处。",
      "A bot account serves one conversation at a time, so its messages have exactly one place to go.",
    ),
    code: [
      at(
        "library/messaging/src/account-holders.ts",
        "哪台服务器正在使用这个机器人",
        "Which server has this bot switched on",
        "enabledAccounts",
      ),
    ],
    places: ["capabilities/world", "capabilities/world/binding"],
    arrows: [{ from: "app", to: "platform", on: "here" }],
  },
  {
    id: "pick-up",
    title: t("服务器取回消息", "The server picks it up"),
    line: t(
      "由绑定了机器人的那段对话所在的服务器自己取回，不需要公网地址。",
      "The server that holds the bot's conversation fetches it itself, so it needs no public address.",
    ),
    more: t(
      "绑定保存在对话所在的那台电脑上。对话在远程机器上时，是那台机器直接连着聊天平台，消息不经过你的电脑。",
      "The binding is stored on the computer that holds the conversation. If that is a remote machine, the machine itself is connected to the platform and the message never passes through your computer.",
    ),
    code: [
      at(
        "library/messaging/src/bridge.ts",
        "启动时连上每个已启用的机器人",
        "Connects every bot that is switched on",
        "MessagingBridge",
      ),
      at(
        "library/messaging/src/feishu-connector.ts",
        "飞书的长连接",
        "Feishu's long-lived connection",
      ),
    ],
    places: ["capabilities/world", "capabilities/world/inbound"],
    arrows: [{ from: "platform", to: "server", on: "each" }],
  },
  {
    id: "clock",
    title: t("到点触发", "The clock starts it"),
    line: t(
      "服务器到点把 schedule/ 里写好的提示词发给 Agent，错过的不补。",
      "At the set time the server sends the prompt written in schedule/. A missed time is not made up.",
    ),
    more: t(
      "可以接着同一段对话，也可以每次新开一段。对话正忙时等它空下来再发。文件属于 Agent，所以在远程机器上的 Agent，由那台机器的服务器触发。",
      "It goes to the same conversation or to a new one each time, and waits if that one is busy. The file belongs to the Agent, so for an Agent on a remote machine it is that machine's server that keeps the time.",
    ),
    code: [
      at(
        "library/platform/src/scheduler.ts",
        "检查时间并触发",
        "Checks the clock and fires",
        "Scheduler",
      ),
    ],
    places: ["capabilities/trigger/target", "capabilities/trigger/busy"],
    arrows: [{ from: "schedule", to: "server", on: "each" }],
  },
  {
    id: "forward",
    title: t("转给远程机器", "Passed on to a remote machine"),
    line: t(
      "对话在远程机器上时，你的服务器经 SSH 转给那边的服务器，回答也从这里回来。",
      "If the conversation is on a remote machine, your server passes it on over SSH, and the answer returns the same way.",
    ),
    more: t(
      "那台机器运行同一版本的服务器，不用开放端口。模型和密钥、安全策略、插件表会从你的服务器送过去；Agent 不会，每台机器有自己的 Agent。\n\n只有管理员能使用远程机器。断线时仍能看到最近显示过的内容。",
      "That machine runs the same version of the server and opens no port. Your server sends it the models with their keys, the security policy and the list of plugins. Agents are not sent: every machine has its own.\n\nRemote machines are for admins only. If the link drops, you can still read what you saw last.",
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
    arrows: [{ from: "server", to: "server", on: "across" }],
  },
  {
    id: "start",
    title: t("启动一个 Task", "A Task starts"),
    line: t(
      "服务器在这段对话里启动一个 Task，从哪里来的消息都一样。",
      "The server starts a Task in this conversation, the same for every way in.",
    ),
    more: t(
      "一段对话同时只运行一个 Task。正忙时，页面上可以选插话、排队或打断；聊天软件和定时任务的消息会排队。",
      "A conversation runs one Task at a time. If it is busy, you choose on the page whether to steer, queue or interrupt; messages from a chat app or a schedule wait their turn.",
    ),
    code: [
      at(
        "library/platform/src/session-manager.ts",
        "启动 Task，转发每条记录",
        "Starts the Task and passes on every record",
        "SessionManager",
      ),
    ],
    places: ["engine/task", "capabilities/chat/steering"],
    arrows: [{ from: "server", to: "context", on: "each" }],
  },
  {
    id: "context",
    title: t("准备上下文", "The context is prepared"),
    line: t(
      "Agent 的要求、Skill 目录、记忆和工具清单，在一段上下文开始时读入。",
      "The Agent's prompt, its list of Skills, memory and tools are read when a context opens.",
    ),
    more: t(
      "之后一直沿用，直到压缩或换模型。所以改了 Agent 的设置，要到下一段上下文才生效。",
      "They hold until the context is compacted or the model is changed, so an edited setting counts from the next context on.",
    ),
    code: [
      at(
        "packages/core/src/agent.ts",
        "读取文件并拼好",
        "Reads the files and puts them together",
        "Agent",
      ),
    ],
    places: ["capabilities/agent", "capabilities/agent/prompt-and-settings"],
    arrows: [{ from: "state", to: "context", on: "each" }],
  },
  {
    id: "request",
    title: t("请求模型", "The model is asked"),
    line: t(
      "对话所在的那台电脑直接请求你选的模型服务。",
      "The computer that holds the conversation asks the model service directly.",
    ),
    more: t(
      "网络中断或对方繁忙时，等一会儿再试。远程机器上的对话从那台机器发出请求，所以模型密钥也要在那里。",
      "If the line drops or the service is busy, the engine waits and tries again. A conversation on a remote machine sends its requests from there, which is why the model keys are there as well.",
    ),
    code: [
      at(
        "packages/core/src/engine/context-engine.ts",
        "循环本身",
        "The loop itself",
        "ContextEngine",
      ),
      at("packages/core/src/llm/generative-model.ts", "发出请求", "Sends the request"),
    ],
    places: ["engine/task/request", "engine/mmsp"],
    arrows: [{ from: "context", to: "model", on: "each" }],
  },
  {
    id: "call",
    title: t("模型要用工具", "The model wants a tool"),
    line: t(
      "回答一边生成一边送回，其中每个工具调用先过审批。",
      "The reply streams back, and every tool call in it first goes through approval.",
    ),
    more: t(
      "依次看钩子、安全策略和这段对话的审批方式。新对话默认全部放行，安全策略默认关闭。\n\n需要你同意时，Task 停下来等，没有时间限制。聊天软件里只会收到一条提醒，要回到页面处理。",
      "Hooks, the security policy and the conversation's approval mode decide, in that order. A new conversation allows everything, and the security policy starts switched off.\n\nWhere your consent is needed the Task waits, for as long as it takes. A chat app only gets a reminder; you answer on the page.",
    ),
    code: [
      at("packages/core/src/hooks/tool-hook.ts", "钩子先判断", "Hooks answer first"),
      at(
        "packages/core/src/internal/command-policy.ts",
        "安全策略",
        "The security policy",
        "withCommandPolicy",
      ),
      at(
        "library/session/src/runtime/approvals.ts",
        "审批方式",
        "The approval mode",
        "makeApprove",
      ),
    ],
    places: ["capabilities/chat/approvals", "capabilities/project/security-policy"],
    arrows: [{ from: "model", to: "approval", on: "each" }],
  },
  {
    id: "run",
    title: t("运行工具", "The tool runs"),
    line: t(
      "允许后，工具就在这台电脑上运行：执行命令，读写文件。",
      "Once allowed, it runs on this very computer: a command, or a change to a file.",
    ),
    more: t(
      "几个工具可以同时跑，用的是服务器所用的系统账号。沙箱默认关闭，由管理员打开。",
      "Several may run at once, with the system account the server runs under. The sandbox is off until an admin turns it on.",
    ),
    code: [
      at(
        "packages/core/src/environment/environment.ts",
        "执行工具",
        "Runs the tools",
        "Environment",
      ),
    ],
    places: ["capabilities/workspace", "capabilities/workspace/sandbox"],
    arrows: [{ from: "approval", to: "tools", on: "each" }],
  },
  {
    id: "again",
    title: t("带着结果再来一圈", "Round again with the result"),
    line: t(
      "结果进入上下文，再问一次模型；它不再调用工具，这一轮就结束。",
      "The result joins the context and the model is asked again. When it calls no tool, the Task is done.",
    ),
    more: t(
      "失败和被拒绝的调用也会作为结果交回，模型可以换一种做法。你插的话也在这时送到。",
      "A failure or a refusal is a result too, so the model can try another way. What you say in the middle of a Task arrives here as well.",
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
    arrows: [{ from: "tools", to: "context", on: "each" }],
  },
  {
    id: "compact",
    title: t("压缩上下文", "The context is compacted"),
    line: t(
      "快满时，模型写一份摘要，对话带着它换到新的上下文继续。",
      "When it is nearly full, the model writes a summary and the conversation goes on in a fresh context.",
    ),
    more: t(
      "写不出摘要时，引擎自己从记录里整理一份。完整的旧记录仍在 traces/ 里。",
      "If no summary can be had, the engine makes a note from the records itself. The full history stays in traces/.",
    ),
    code: [
      at(
        "packages/core/src/engine/compaction-rules.ts",
        "什么时候该压缩",
        "When it is due",
        "compactionTrigger",
      ),
    ],
    places: ["capabilities/session/compaction"],
    arrows: [{ from: "context", to: "compaction", on: "each" }],
  },
  {
    id: "record",
    title: t("逐条记录", "Every step is recorded"),
    line: t(
      "每一步发生时就写进 traces/，重启后对话从这里恢复。",
      "Each step is written to traces/ as it happens. After a restart the conversation is restored from there.",
    ),
    code: [
      at("packages/core/src/trace/writer.ts", "逐行追加", "Appends line by line", "Writer"),
      at("packages/core/src/trace/resume.ts", "从文件恢复", "Restores from the file"),
    ],
    places: ["capabilities/session/trace", "capabilities/session/resume", "engine/task/trace"],
    arrows: [{ from: "session", to: "traces", on: "each" }],
  },
  {
    id: "hand-back",
    title: t("回答交给服务器", "The reply goes to the server"),
    line: t(
      "引擎产生的每条记录，马上交给同一台电脑上的服务器。",
      "Every record the engine makes goes at once to the server on the same computer.",
    ),
    more: t(
      "引擎和服务器在同一个进程里。对话在远程机器上时，记录再沿 SSH 回到你的服务器。",
      "Engine and server share one process. For a conversation on a remote machine, the records then return to your server over SSH.",
    ),
    code: [
      at(
        "library/platform/src/session-manager.ts",
        "转发每条记录",
        "Passes on every record",
        "SessionManager",
      ),
      at(
        "library/session/src/runtime/channel.ts",
        "发给所有在听的一方",
        "Sends it to everyone who listens",
        "Channel",
      ),
    ],
    places: ["engine/task"],
    arrows: [{ from: "session", to: "server", on: "each" }],
  },
  {
    id: "show",
    title: t("实时显示", "Shown live"),
    line: t(
      "回答实时回到页面、CLI 或你的程序；关掉页面，Task 照样继续。",
      "The answer returns live to the page, the CLI or your program. Close the page and the Task goes on.",
    ),
    more: t(
      "开了几个页面，内容都一样；断线重连后，会接着上次收到的地方继续。",
      "Several open pages all show the same, and after a dropped connection a page goes on from the last piece it received.",
    ),
    code: [
      at(
        "library/session/src/runtime/channel.ts",
        "断线后从哪里继续",
        "Where a page goes on after a dropped connection",
        "Channel",
      ),
    ],
    places: ["capabilities/chat"],
    arrows: [{ from: "server", to: "ways", on: "here" }],
  },
  {
    id: "answer",
    title: t("发回聊天软件", "Sent back to the chat app"),
    line: t(
      "取回消息的那台服务器，把写完的每条回答发回聊天平台，再到你的手机。",
      "The server that picked the message up sends each finished reply back through the platform to your phone.",
    ),
    more: t(
      "回答里提到的文件随后送到。也可以设成只发最后一条。",
      "The files a reply mentions follow it. You can also choose to get the last reply only.",
    ),
    code: [
      at("library/messaging/src/bridge.ts", "转发回答", "Passes the replies on", "MessagingBridge"),
      at(
        "library/messaging/src/reply-files.ts",
        "挑出回答里提到的文件",
        "Finds the files a reply mentions",
      ),
    ],
    places: ["capabilities/world", "capabilities/world/outbound"],
    arrows: [
      { from: "server", to: "platform", on: "each" },
      { from: "platform", to: "app", on: "here" },
    ],
  },
];

const LOOP = [
  "start",
  "context",
  "request",
  "call",
  "run",
  "again",
  "compact",
  "record",
  "hand-back",
] as const;

/** A named way through the drawing: which steps, and on which of the two computers. */
export interface RunRoute {
  id: string;
  title: Text;
  /** What runs where, in a sentence or two. */
  line: Text;
  on: Computer;
  steps: readonly string[];
}

export const RUN_ROUTES: readonly RunRoute[] = [
  {
    id: "page",
    title: t("从页面发起", "From the page"),
    line: t(
      "循环、工具和文件都在你的电脑上，出去的只有模型请求。",
      "The loop, the tools and the files are on your computer. Only the model requests go out.",
    ),
    on: "here",
    steps: ["send", ...LOOP, "show"],
  },
  {
    id: "chat",
    title: t("从聊天软件发起", "From a chat app"),
    line: t(
      "你的电脑自己取回消息并完成工作，所以它要开着，服务器要在运行。",
      "Your computer fetches the message and does the work, so it has to be on, with the server running.",
    ),
    on: "here",
    steps: ["write", "pick-up", ...LOOP, "answer"],
  },
  {
    id: "remote",
    title: t("在远程机器上运行", "On a remote machine"),
    line: t(
      "你的电脑只负责转发和显示，循环、工具和文件都在远程机器上。",
      "Your computer only passes things on and shows them. The loop, the tools and the files are on the remote machine.",
    ),
    on: "there",
    steps: ["send", "forward", ...LOOP, "show"],
  },
  {
    id: "chat-remote",
    title: t("飞书 → 远程机器", "Feishu → remote machine"),
    line: t(
      "远程机器自己取回消息、完成工作、发回回答，全程不经过你的电脑，它关着也行。",
      "The remote machine fetches the message, does the work and answers. Nothing passes through your computer, which may be off.",
    ),
    on: "there",
    steps: ["write", "pick-up", ...LOOP, "answer"],
  },
  {
    id: "clock",
    title: t("定时任务", "On a schedule"),
    line: t(
      "Agent 所在的电脑到点自己开始，没有人在页面前也一样；结果留在对话里。",
      "The Agent's own computer starts it on time, with nobody at the page. The result waits in the conversation.",
    ),
    on: "here",
    steps: ["clock", ...LOOP, "show"],
  },
];

/** Said while no route is chosen. */
export const RUNS_LEAD: Text = t(
  "两台电脑上是同一个服务器。一段对话属于其中一台，它的循环、工具和文件就都在那一台上。",
  "Both computers run the same server. A conversation belongs to one of them, and its loop, tools and files are all there.",
);
export const RUNS_LABELS = {
  drawing: t("从消息到回答的路线图", "The way from a message to its answer"),
  routes: t("看一条路线", "Follow a route"),
  steps: t("图上的编号", "The numbers in the drawing"),
  ways: t("你从这里发起", "You start here"),
  ssh: t("SSH", "SSH"),
};

/** One arrow as it is drawn. */
export interface RunLine {
  key: string;
  step: string;
  from: BoxId;
  to: BoxId;
  /** Which computer it belongs to; null for one that is neither's alone. */
  on: Computer | null;
}

const TWICE = new Set<string>([...Object.keys(COMPUTER_BOXES), "session"]);
const boxOn = (box: SharedBox | ComputerBox, on: Computer): BoxId =>
  (TWICE.has(box) ? `${box}@${on}` : box) as BoxId;

export const RUN_LINES: readonly RunLine[] = RUN_STEPS.flatMap((step) =>
  step.arrows.flatMap(({ from, to, on }): RunLine[] => {
    const line = (a: Computer, b: Computer, whose: Computer | null): RunLine => ({
      key: `${step.id}:${boxOn(from, a)}>${boxOn(to, b)}`,
      step: step.id,
      from: boxOn(from, a),
      to: boxOn(to, b),
      on: whose,
    });
    if (on === "across") return [line("here", "there", null)];
    if (on === "each") return [line("here", "here", "here"), line("there", "there", "there")];
    return [line(on, on, null)];
  }),
);

/** What the page's selection calls a step: `runs:<step>`. */
export const runKey = (step: string): string => `runs:${step}`;
/** Every step under that name, for the detail panel. */
export const RUN_ITEMS: Readonly<Record<string, RunStep>> = Object.fromEntries(
  RUN_STEPS.map((step) => [runKey(step.id), step]),
);

export const placeOf = (box: BoxId): string | null => {
  const [name, on] = box.split("@") as [string, Computer | undefined];
  if (name === "session") return SESSION.place;
  if (on) return COMPUTER_BOXES[name as keyof typeof COMPUTER_BOXES].place;
  return name === "ways" ? null : SHARED_BOXES[name as keyof typeof SHARED_BOXES].place;
};

/** What is strong while the rest fades. */
export interface RunFocus {
  lines: ReadonlySet<string>;
  boxes: ReadonlySet<BoxId>;
  steps: ReadonlySet<string>;
}

const focusOn = (lines: readonly RunLine[]): RunFocus => ({
  lines: new Set(lines.map(({ key }) => key)),
  boxes: new Set(lines.flatMap(({ from, to }) => [from, to])),
  steps: new Set(lines.map(({ step }) => step)),
});

export const focusOnStep = (step: string): RunFocus =>
  focusOn(RUN_LINES.filter((line) => line.step === step));

export const focusOnBox = (box: BoxId): RunFocus => {
  const focus = focusOn(RUN_LINES.filter(({ from, to }) => from === box || to === box));
  return { ...focus, boxes: new Set([...focus.boxes, box]) };
};

export function focusOnRoute(route: RunRoute): RunFocus {
  return focusOn(
    RUN_LINES.filter(
      ({ step, on }) => route.steps.includes(step) && (on === null || on === route.on),
    ),
  );
}

/** What the page has chosen, seen from here; null when this drawing has nothing to say about it. */
export function focusOnSelected(selected: string): RunFocus | null {
  const step = RUN_ITEMS[selected];
  if (step) return focusOnStep(step.id);
  const lines = RUN_LINES.filter(
    ({ step: id, from, to }) =>
      placeOf(from) === selected ||
      placeOf(to) === selected ||
      RUN_ITEMS[runKey(id)]!.places.includes(selected),
  );
  return lines.length > 0 ? focusOn(lines) : null;
}
