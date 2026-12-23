/**
 * One Task as a sequence diagram: who takes part, and what they say to each other, in order.
 * The order is that of `Session.run` and `ContextEngine.run`; every message names its code.
 */
import type { CodeRef, Text } from "../../../../../docs/map/src/types";
import type { Tone, ViewData, ViewItem } from "./types";

const t = (zh: string, en: string): Text => ({ zh, en });

const at = (path: string, zh: string, en: string, symbol?: string): CodeRef => ({
  path,
  role: t(zh, en),
  ...(symbol ? { symbol } : {}),
});

const ENGINE = "packages/core/src/engine/context-engine.ts";
const SESSION = "packages/core/src/session.ts";
const MANAGER = "library/platform/src/session-manager.ts";

export const LIFELINE_IDS = ["you", "page", "server", "engine", "model", "tools", "trace"] as const;
export type LifelineId = (typeof LIFELINE_IDS)[number];

export interface Lifeline {
  id: LifelineId;
  title: Text;
  tone: Tone;
  /** Its place on the map; without one it is an item of this view. */
  place?: string;
}

export const LIFELINES: readonly Lifeline[] = [
  { id: "you", title: t("你", "You"), tone: "scenario" },
  {
    id: "page",
    title: t("页面或 CLI", "Page or CLI"),
    tone: "entrance",
    place: "entrances/web",
  },
  { id: "server", title: t("服务器", "Server"), tone: "engine", place: "engine/server" },
  { id: "engine", title: t("引擎", "Engine"), tone: "engine", place: "engine/core" },
  { id: "model", title: t("模型", "Model"), tone: "outside", place: "capabilities/model" },
  { id: "tools", title: t("工具", "Tools"), tone: "capability", place: "capabilities/agent/tools" },
  {
    id: "trace",
    title: t("Trace", "Trace"),
    tone: "storage",
    place: "capabilities/session/trace",
  },
];

export interface Message extends ViewItem {
  id: string;
  from: LifelineId;
  to: LifelineId;
  /** A dashed line: an answer, or something shown without being asked for. */
  answer?: boolean;
}

/** `loop` repeats, `opt` happens only under its condition: the frames of UML. */
export interface Frame {
  id: string;
  kind: "loop" | "opt";
  when: Text;
  steps: readonly (Message | Frame)[];
}

export const isFrame = (step: Message | Frame): step is Frame => "steps" in step;

export const STEPS: readonly (Message | Frame)[] = [
  {
    id: "send",
    from: "you",
    to: "page",
    title: t("发送消息", "Send a message"),
    line: t("写下要做的事，按回车。", "You write what you want done and press Enter."),
    more: t(
      "在桌面端、浏览器和终端里都一样。聊天软件、定时任务和 Agent API 也会走到第 2 步，只是没有页面。",
      "The desktop app, the browser and the terminal all work this way. A chat app, a schedule or the Agent API also arrives at step 2, without a page.",
    ),
    code: [
      at("library/session/src/web/chat", "页面里的对话", "The chat in the page"),
      at("packages/cli/src/commands/chat.ts", "终端里的对话", "The chat in the terminal"),
    ],
    places: ["capabilities/chat", "engine/task/message"],
  },
  {
    id: "start",
    from: "page",
    to: "server",
    title: t("启动一个 Task", "Start a Task"),
    line: t(
      "服务器立刻答复「收到」，此后关掉页面也不影响它工作。",
      "The server answers at once. From here on you may close the page.",
    ),
    more: t(
      "如果这是第一条消息，会先建好 Session。对话正忙时，由你选择插话、排队还是打断。",
      "A first message creates the Session beforehand. If the chat is busy, you choose whether to steer, queue or interrupt.",
    ),
    code: [
      at(
        "packages/server/src/http/routes/sessions.ts",
        "POST /api/sessions/:sessionId/tasks",
        "POST /api/sessions/:sessionId/tasks",
      ),
    ],
    places: ["capabilities/chat/steering", "engine/task/message"],
  },
  {
    id: "hand-over",
    from: "server",
    to: "engine",
    title: t("交给引擎", "Hand it over"),
    line: t(
      "附上一个回调：工具能不能运行，由服务器回答。",
      "With a callback: the server decides whether a tool may run.",
    ),
    more: t(
      "引擎和服务器在同一个进程里。一段对话同时只运行一个 Task。",
      "Engine and server share one process. A conversation runs one Task at a time.",
    ),
    code: [
      at(
        MANAGER,
        "启动 Task，转发每条记录",
        "Starts the Task and passes on every record",
        "SessionManager",
      ),
      at(SESSION, "引擎一侧的入口", "The way in on the engine's side", "Session"),
    ],
    places: ["engine/task/message"],
  },
  {
    id: "context",
    from: "engine",
    to: "engine",
    title: t("准备上下文", "Prepare the context"),
    line: t(
      "读 Agent 的文件，得到系统提示词和工具清单。",
      "The Agent's files give the system prompt and the list of tools.",
    ),
    more: t(
      "只在对话开始时做一次，之后一直沿用，直到压缩或换模型。所以改了 Agent 的设置，要到下一段上下文才生效。MCP 服务也在这时连接。",
      "This happens once, as a conversation opens, and holds until it is compacted or changes models. So an edited Agent setting counts from the next context on. MCP servers are connected here too.",
    ),
    code: [
      at(
        "packages/core/src/agent.ts",
        "读取文件并拼好",
        "Reads the files and puts them together",
        "Agent",
      ),
      at(
        "packages/core/src/hooks/prompt-hook.ts",
        "钩子可以补充要求",
        "Hooks may add instructions",
      ),
    ],
    places: [
      "capabilities/agent/prompt-and-settings",
      "engine/disk/agent-state",
      "engine/task/message",
    ],
  },
  {
    id: "record-input",
    from: "engine",
    to: "trace",
    title: t("记下你的消息", "Record your message"),
    line: t("先写进文件，再去问模型。", "It is on disk before the model is asked."),
    code: [at("packages/core/src/trace/writer.ts", "逐行追加", "Appends line by line", "Writer")],
    places: ["engine/task/trace", "engine/task/message"],
  },
  {
    id: "turns",
    kind: "loop",
    when: t("直到某次回答不再调用工具", "until a reply calls no tool"),
    steps: [
      {
        id: "request",
        from: "engine",
        to: "model",
        title: t("请求", "Request"),
        line: t(
          "带上历史、新消息和工具说明。",
          "The history, what is new, and the description of the tools.",
        ),
        more: t(
          "请求从你的电脑直接发给你选的供应商。网络中断或对方繁忙时，等一会儿再试。",
          "It goes from your computer straight to the provider you chose. If the line drops or the provider is busy, the engine waits and tries again.",
        ),
        code: [
          at(
            ENGINE,
            "发出请求并判断下一步",
            "Sends it and decides what comes next",
            "ContextEngine",
          ),
          at("packages/core/src/llm/generative-model.ts", "交给 MMSP", "Hands over to MMSP"),
        ],
        places: ["engine/task/request", "engine/mmsp"],
      },
      {
        id: "reply",
        from: "model",
        to: "engine",
        answer: true,
        title: t("流式回答", "Streamed reply"),
        line: t(
          "文字和工具调用，生成一点就送来一点。",
          "Text and tool calls arrive piece by piece, as they are written.",
        ),
        code: [
          at(
            "packages/core/src/llm/generative-model.ts",
            "把流转成记录",
            "Turns the stream into records",
            "GenerativeModel",
          ),
        ],
        places: ["engine/task/request"],
      },
      {
        id: "show",
        from: "engine",
        to: "page",
        answer: true,
        title: t("实时显示", "Shown live"),
        line: t(
          "由服务器转发；开了几个页面，内容都一样。",
          "The server passes it on. Several open pages all show the same.",
        ),
        more: t(
          "断线重连后，会接着上次收到的地方继续。",
          "After a dropped connection the page goes on from the last piece it received.",
        ),
        code: [
          at(
            "library/session/src/runtime/channel.ts",
            "把记录发给所有打开的页面",
            "Sends the records to every open page",
            "Channel",
          ),
        ],
        places: ["capabilities/chat"],
      },
      {
        id: "may-run",
        from: "engine",
        to: "server",
        title: t("能运行吗？", "May it run?"),
        line: t(
          "依次看钩子、安全策略和这段对话的审批方式。",
          "Hooks, the security policy and the chat's approval mode, in that order.",
        ),
        more: t(
          "新对话默认全部放行，安全策略默认关闭。被拒绝的调用也会作为结果告诉模型，它可以换一种做法。",
          "A new chat allows everything by default, and the security policy starts switched off. A refusal goes back to the model as a result, so it can try another way.",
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
        places: ["engine/task/approval", "capabilities/project/security-policy"],
      },
      {
        id: "asking",
        kind: "opt",
        when: t("需要你批准", "your approval is needed"),
        steps: [
          {
            id: "ask-you",
            from: "server",
            to: "you",
            title: t("允许还是拒绝？", "Allow or deny?"),
            line: t(
              "Task 停在这里等你，没有时间限制。",
              "The Task waits here for you, for as long as it takes.",
            ),
            code: [
              at(
                "library/session/src/runtime/approvals.ts",
                "等待你的回答",
                "Waits for your answer",
                "ApprovalRegistry",
              ),
            ],
            places: ["engine/task/approval", "capabilities/chat/approvals"],
          },
        ],
      },
      {
        id: "run",
        from: "engine",
        to: "tools",
        title: t("运行工具", "Run the tool"),
        line: t(
          "执行命令、改文件或操作浏览器；几个工具可以同时跑。",
          "A command, a file edit, a browser step. Several may run at once.",
        ),
        more: t(
          "工具在你的电脑上运行，用的是你的系统账号。沙箱默认关闭，需要管理员打开。",
          "Tools run on your computer, with your system account. The sandbox is off until an admin turns it on.",
        ),
        code: [
          at(
            "packages/core/src/environment/environment.ts",
            "执行工具",
            "Runs the tools",
            "Environment",
          ),
          at("packages/core/src/environment/tools", "内置工具", "The built-in tools"),
        ],
        places: ["engine/task/tools", "capabilities/workspace/sandbox"],
      },
      {
        id: "result",
        from: "tools",
        to: "engine",
        answer: true,
        title: t("结果", "Result"),
        line: t(
          "成功或失败都会交回，作为下一次请求的内容。",
          "Success or failure, it becomes part of the next request.",
        ),
        code: [
          at(ENGINE, "收齐这一轮的结果", "Collects the results of the round", "ContextEngine"),
        ],
        places: ["engine/task/tools"],
      },
      {
        id: "record-turn",
        from: "engine",
        to: "trace",
        title: t("逐条记录", "Record every step"),
        line: t(
          "回答、审批和结果，发生一条写一条。",
          "Replies, approvals and results are written as they happen.",
        ),
        more: t(
          "服务重启后，对话就从这个文件恢复。",
          "After a restart, this file is what the conversation is restored from.",
        ),
        code: [
          at("packages/core/src/trace/writer.ts", "逐行追加", "Appends line by line", "Writer"),
          at("packages/core/src/trace/resume.ts", "从文件恢复", "Restores from it", "resumeTrace"),
        ],
        places: ["engine/task/trace", "capabilities/session/resume", "engine/disk/traces"],
      },
      {
        id: "compaction",
        kind: "opt",
        when: t("上下文快满了", "the context is nearly full"),
        steps: [
          {
            id: "compact",
            from: "engine",
            to: "model",
            title: t("写一份交接", "Write a hand-over"),
            line: t(
              "模型写下摘要，引擎带着它换一段新的上下文继续。",
              "The model sums up, and the engine goes on in a fresh context.",
            ),
            more: t(
              "写不出摘要时，引擎自己从记录里整理一份。完整的旧记录仍在 Trace 里。",
              "If no summary can be had, the engine makes a note from the records itself. The full history stays in the Trace.",
            ),
            code: [
              at(
                "packages/core/src/engine/compaction-rules.ts",
                "什么时候该压缩",
                "When it is due",
                "compactionTrigger",
              ),
              at(
                "packages/core/src/engine/compaction-carry.ts",
                "引擎自己整理的交接",
                "The note the engine makes itself",
              ),
            ],
            places: ["capabilities/session/compaction"],
          },
        ],
      },
    ],
  },
  {
    id: "end",
    from: "engine",
    to: "page",
    answer: true,
    title: t("Task 结束", "The Task ends"),
    line: t(
      "最后一条回答已经显示；排队的消息接着开始。",
      "The last reply is on screen. A queued message starts now.",
    ),
    more: t(
      "结束前会问一遍钩子，它可以要求再做一轮，目标模式就是这样持续工作的。",
      "Before it ends, hooks are asked and may call for another round. That is how Goal mode keeps going.",
    ),
    code: [
      at(
        "packages/core/src/hooks/stop-hook.ts",
        "结束时的钩子",
        "The hooks at the end",
        "runStopHooks",
      ),
      at(
        MANAGER,
        "宣布空闲，启动排队的消息",
        "Announces it and starts what is queued",
        "SessionManager",
      ),
    ],
    places: ["extensions/plugins/goal", "capabilities/chat/goal-and-plan"],
  },
  {
    id: "notice",
    from: "page",
    to: "you",
    answer: true,
    title: t("通知你", "Tells you"),
    line: t(
      "你不在页面上时弹出系统通知，需要先在设置里打开。",
      "A system notification if you are elsewhere, once you switch it on.",
    ),
    code: [
      at(
        "packages/web/src/state/use-completion-notifications.ts",
        "判断要不要通知",
        "Decides whether to notify",
        "useCompletionNotifications",
      ),
    ],
    places: ["capabilities/chat"],
  },
];

/** The messages from top to bottom; a message's number is its place in this list, from 1. */
export const messagesOf = (steps: readonly (Message | Frame)[]): Message[] =>
  steps.flatMap((step) => (isFrame(step) ? messagesOf(step.steps) : [step]));
export const MESSAGES: readonly Message[] = messagesOf(STEPS);

const YOU: ViewItem = {
  title: t("你", "You"),
  line: t(
    "发出消息，需要时批准工具，最后看结果。",
    "You send the message, approve a tool when asked, and read the result.",
  ),
  places: ["capabilities/chat"],
};

/** The place this whole diagram is about: with it chosen, nothing fades. */
const WHOLE = "engine/task";
const VIEW = "task:";
export const lifelineKey = (line: Lifeline): string => line.place ?? `${VIEW}${line.id}`;

export const task: ViewData = {
  places: () => [
    ...new Set([
      ...LIFELINES.flatMap(({ place }) => place ?? []),
      ...MESSAGES.flatMap(({ places }) => places ?? []),
      WHOLE,
    ]),
  ],
  items: { you: YOU, ...Object.fromEntries(MESSAGES.map((one) => [one.id, one])) },
  /** A message goes with its two ends; a lifeline with its messages; a place with those about it. */
  near(id) {
    const message = MESSAGES.find((one) => `${VIEW}${one.id}` === id);
    const ends = (one: Message) =>
      LIFELINES.filter((line) => line.id === one.from || line.id === one.to).map(lifelineKey);
    if (message) return ends(message);
    const line = LIFELINES.find((one) => lifelineKey(one) === id);
    const about = MESSAGES.filter(
      (one) =>
        id === WHOLE || one.from === line?.id || one.to === line?.id || one.places?.includes(id),
    );
    return about.flatMap((one) => [`${VIEW}${one.id}`, ...ends(one)]);
  },
};
