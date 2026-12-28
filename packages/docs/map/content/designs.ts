import type { CodeRef, MapLink, MapNodeInput, Text } from "../src/types";

/**
 * What makes the engine work well: one idea to a place, and the figure the page draws of it
 * (packages/landing/src/components/map/designs). A title is the claim, `more` is how it is done and
 * what was measured. A measurement names where it was published and is never typed without it.
 */

const t = (zh: string, en: string): Text => ({ zh, en });
const at = (path: string, zh: string, en: string, symbol?: string): CodeRef => ({
  path,
  role: t(zh, en),
  ...(symbol ? { symbol } : {}),
});
const post = (slug: string, zh: string, en: string): MapLink => ({
  label: t(zh, en),
  href: `/blog/${slug}/`,
});

const design = (
  id: string,
  title: Text,
  line: Text,
  rest: { more: Text; code: CodeRef[]; links?: MapLink[] },
): MapNodeInput => ({
  id: `engine/designs/${id}`,
  parent: "engine/designs",
  kind: "part",
  title,
  line,
  status: "shipped",
  weight: 1,
  ...rest,
});

const CONTEXT_POST = post(
  "context-slope",
  "实验过程：上下文为什么越跑越长",
  "The experiment: why a context grows",
);

export const designs: MapNodeInput[] = [
  {
    id: "engine/designs",
    parent: "engine",
    kind: "group",
    title: t("关键设计", "Key designs"),
    line: t(
      "Agent 跑得久、跑得稳、越用越强的原因。",
      "Why an Agent runs long, safely, and improves.",
    ),
    status: "shipped",
    weight: 1,
  },
  design(
    "output-to-disk",
    t("输出再长，也撑不满上下文", "Long output never fills the context"),
    t("超长的结果存成文件，要用再读。", "A long result becomes a file, read when needed."),
    {
      more: t(
        "一次工具结果超过 16,000 字符时，模型只看到开头、结尾和文件的位置，全文存在这次对话的文件夹里。\n\n实测让 Agent 依次读 16 份各 64,000 字符的日志：不设上限，每步多出 16,297 个 Token，第 13 次请求就要压缩；有上限，每步多 4,163 个，全部读完只有 69,571 个。数字是用脚本模拟模型回复、按字符估算的。",
        "When a tool returns more than 16,000 characters, the model sees the head, the tail and where the file is. The whole text is kept in this chat's folder.\n\nMeasured on an Agent that reads 16 logs of 64,000 characters each: without the limit every step adds 16,297 tokens and request 13 has to compact; with it a step adds 4,163, and all 16 are read at 69,571. The replies were scripted and tokens estimated from characters.",
      ),
      code: [
        at(
          "packages/core/src/environment/truncated-tool-output-archive.ts",
          "把全文存成文件",
          "Keeps the whole text as a file",
        ),
        at("packages/core/src/environment/environment.ts", "截断输出", "Bounds the output"),
      ],
      links: [CONTEXT_POST],
    },
  ),
  design(
    "skills-on-demand",
    t("Skill 再多，用到才读", "Many Skills, read only when used"),
    t("开头只放一份目录，每个 Skill 一行。", "The start holds an index, one line for each Skill."),
    {
      more: t(
        "系统提示词里只有每个 Skill 的名字和用途，模型需要时再去读对应的 SKILL.md。\n\n按内置的 35 个 Skill 估算：全部读进来要 183,403 个 Token；只放目录是 2,843 个，再读一个 Skill 和它的参考资料，平均共 8,083 个，少 95.6%。",
        "The system prompt has each Skill's name and what it is for. The model opens the SKILL.md it needs.\n\nEstimated for the 35 built-in Skills: loading them all takes 183,403 tokens. The index takes 2,843, and with one Skill and its reference files the average is 8,083, which is 95.6% less.",
      ),
      code: [
        at("packages/core/src/state/default-config.ts", "系统提示词", "The system prompt"),
        at("packages/skills", "读取 SKILL.md", "Reads a SKILL.md"),
      ],
      links: [CONTEXT_POST],
    },
  ),
  design(
    "stable-start",
    t("开头不变，缓存一直有效", "The start never changes, so caching works"),
    t("中途改的设置，下一段上下文才生效。", "A change made midway waits for the next context."),
    {
      more: t(
        "模型服务商会缓存请求里和上次相同的开头，便宜得多。工具定义和系统提示词排在最前面，所以在一段上下文里它们从不改动。\n\n实测同样两个任务的 10 次请求：正常情况下缓存命中 86.79%，输入费用 0.0784 美元；如果每次请求都刷新开头的时间，命中率是 0，费用 0.3891 美元，是原来的 4.96 倍。缓存由脚本模拟，费用按 Claude Sonnet 4.6 的公开价格估算。",
        "A model provider caches the start that a request shares with the one before, at a much lower price. Tool definitions and the system prompt come first, so they stay the same within a context.\n\nMeasured on 10 requests for the same two tasks: normally 86.79% of the input is read from the cache and the input costs $0.0784. With a clock refreshed at the start of every request nothing is, and it costs $0.3891, 4.96 times as much. The cache was simulated and the cost estimated from the list prices of Claude Sonnet 4.6.",
      ),
      code: [
        at("packages/core/src/engine/context-engine.ts", "一段上下文", "One context"),
        at("packages/core/src/llm/generative-model.ts", "保存开头", "Holds the start"),
      ],
      links: [post("testing-agent-harnesses", "怎样测试缓存", "How the caching is tested")],
    },
  ),
  design(
    "subagents",
    t("大活分出去，主对话只收结论", "Hand off big work, get back the answer"),
    t("子 Agent 用自己的上下文，在后台做。", "A subagent works in a context of its own."),
    {
      more: t(
        "子 Agent 读过的文件、跑过的命令都留在它自己的对话里，主对话只多出一段结论。它在后台做的时候，主 Agent 可以接着做别的；要追问，就在原来的子 Agent 上接着聊。",
        "The files a subagent reads and the commands it runs stay in its own conversation. The main one grows by the answer only. While it works in the background the main Agent goes on, and a follow-up goes to the same subagent.",
      ),
      code: [
        at("packages/core/src/environment/tools/run-subagent.ts", "启动子 Agent", "Starts one"),
        at(
          "packages/core/src/environment/tools/input-subagent.ts",
          "接着和它说",
          "Goes on with one",
        ),
      ],
    },
  ),
  design(
    "two-gates",
    t("动手之前，先过两道门", "Two gates before anything runs"),
    t("审批决定做不做，沙箱限制碰什么。", "Approval says whether, the sandbox says how far."),
    {
      more: t(
        "第一道门是审批：钩子和安全策略可以拦下一次调用，否则按这次对话的审批方式处理。第二道门是沙箱：命令只能碰到允许的文件和网络。\n\n两道门默认都开着：审批是全部放行，沙箱是关闭。处理重要的文件之前，先改这两项。",
        "The first gate is approval: a hook or the security policy can stop a call, otherwise the chat's approval mode decides. The second is the sandbox: a command reaches only the files and the network it is allowed.\n\nBoth stand open by default: everything is approved and the sandbox is off. Change the two before you work on files that matter.",
      ),
      code: [
        at("packages/core/src/internal/command-policy.ts", "安全策略", "The security policy"),
        at("library/sandbox/src/policy.ts", "沙箱的规则", "What the sandbox allows"),
      ],
    },
  ),
  design(
    "trace",
    t("关掉再打开，从原处接着聊", "Close it, open it, carry on"),
    t("每一步都写进 Trace，恢复只靠它。", "Each step goes to the Trace; restoring needs no more."),
    {
      more: t(
        "Trace 是只增不改的文件，对话里发生的每件事都记在里面。服务器不另外保存对话，重启后把 Trace 读一遍，就回到中断的地方。",
        "The Trace is a file that only grows, with everything that happened in the conversation. The server keeps no other copy: after a restart it reads the Trace and is back where it stopped.",
      ),
      code: [
        at("packages/core/src/trace/writer.ts", "写入", "Writes it", "Writer"),
        at("packages/core/src/trace/resume.ts", "恢复", "Restores from it", "resumeTrace"),
      ],
    },
  ),
  design(
    "hot-update",
    t("换新版本，手里的活不停", "A new version, and work goes on"),
    t("新请求先等着，换好了再处理。", "New requests wait and go to the new version."),
    {
      more: t(
        "底层一小块代码一直在，它替旧版本保管打开的终端、SSH 连接和正在做的 Task，再交给新版本。新版本启动不了，就退回旧版本。\n\n新版本接不上正在做的 Task 时，会先停下它，再自动接着做。",
        "A small layer stays. It holds the open terminals, the SSH connections and the running Tasks for the old version and hands them to the new one. If the new version cannot start, the old one goes on.\n\nA running Task that the new version cannot take over is stopped and started again.",
      ),
      code: [
        at("packages/hmr/src/host.ts", "更新的主流程", "The update itself", "HmrHost"),
        at("packages/hmr/src/resources.ts", "保管这些", "Holds them", "HotResources"),
      ],
    },
  ),
  design(
    "tools-for-any-model",
    t("看不了图的模型，也能看图", "A model without eyes can still see"),
    t("多模态工具请别的模型帮忙，带回文字。", "Multimodal tools ask another model and bring text."),
    {
      more: t(
        "对话用的模型只要会调用工具就行。看图、画图、听录音和搜索这些事，由工具交给擅长的模型，再把文字或文件的位置带回来。",
        "The chat's model only has to call tools. Reading pictures, drawing, hearing and searching go through a tool to a model that is good at it, and text or a file's place comes back.",
      ),
      code: [at("plugins/multimodal-tools", "多模态工具插件", "The multimodal tools plugin")],
    },
  ),
  design(
    "plugins",
    t("一个插件，同时扩展四个地方", "One plugin extends four places"),
    t("服务端、CLI、界面和 Agent 一起接上。", "Server, CLI, page and Agent, all at once."),
    {
      more: t(
        "插件写明自己提供什么、需要什么，内核检查后接到对应的位置。少了某样东西的插件会被单独留下，其余照常启动。产品自带的功能也用同样的方式接入。",
        "A plugin says what it offers and what it needs. The kernel checks it and connects each piece to its place. A plugin whose needs are not met is left out and the rest starts. The product's own features plug in the same way.",
      ),
      code: [
        at("packages/core/src/kernel/boot.ts", "检查并启动", "Checks and boots"),
        at("packages/server/src/platform.ts", "服务器的模块清单", "The server's own modules"),
      ],
    },
  ),
  design(
    "evolve",
    t("做题、改自己，再考一次", "Take a test, improve, take it again"),
    t("错在哪里写进 Skill，用新题检验。", "What went wrong becomes a Skill, checked on new tasks."),
    {
      more: t(
        "自进化工作台让 Agent 做一套练习题，根据得分和过程修改自己的 Skill，再用没见过的题检验。\n\n在 GDPEVO Essential 的 30 道新题上，DeepSeek-V4.1-Flash 平均 56.32 分；用 SkillOpt 练过之后 70.25 分，训练花费 3.89 美元。不是每种方法在每个领域都有效：6 个领域里有一个，两种方法的得分反而略有下降。",
        "The self-evolution workbench gives an Agent practice tasks, has it change its own Skill by the scores and the record of its work, and checks it on tasks it has not seen.\n\nOn the 30 held-out tasks of GDPEVO Essential, DeepSeek-V4.1-Flash scores 56.32 on average, and 70.25 after practice with SkillOpt, which cost $3.89. Not every method helps in every field: in one of the six, two methods even scored a little lower.",
      ),
      code: [
        at(
          "library/plugin/src/builtin-market.json",
          "自进化工作台和各种方法都是插件",
          "The workbench and each method are plugins",
        ),
      ],
      links: [post("gdpevo-self-evolution", "实验全文", "The whole experiment")],
    },
  ),
];
