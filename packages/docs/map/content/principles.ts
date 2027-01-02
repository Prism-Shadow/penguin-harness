import type { MapNodeInput, Text } from "../src/types";

/**
 * The principles for a person. The English titles are the headings below "## Principles" in
 * `.agents/skills/penguin-harness-dev/reference/principles.md`, in its order, and the build
 * compares the two.
 */

const t = (zh: string, en: string): Text => ({ zh, en });

const principle = (
  id: string,
  title: Text,
  line: Text,
  /** Which side to take when two good things disagree. */
  choice: Text,
  /** What goes against it. */
  against: Text,
  weight: 1 | 2 = 2,
): MapNodeInput => ({
  id: `rules/principles/${id}`,
  parent: "rules/principles",
  kind: "principle",
  title,
  line,
  status: "shipped",
  weight,
  more: t(
    `**取舍时**：${choice.zh}\n\n**反例**：${against.zh}`,
    `**When torn**: ${choice.en}\n\n**Against it**: ${against.en}`,
  ),
});

/** One that holds for every component: its title stands below the world map. */
const overall = (...[id, title, line, choice, against]: Parameters<typeof principle>) =>
  principle(id, title, line, choice, against, 1);

export const principles: MapNodeInput[] = [
  {
    id: "rules/principles",
    parent: "rules",
    kind: "group",
    title: t("设计原则", "Design principles"),
    line: t("几种做法里，选哪一种。", "What decides between several ways."),
    status: "shipped",
    weight: 1,
    stat: { label: t("条原则", "principles"), from: "count:principles" },
  },
  overall(
    "context",
    t("上下文只放任务所需", "An Agent reads only what the job needs"),
    t(
      "放进上下文的每个字，每次请求都要付钱。",
      "Every word in its context is paid for on each request.",
    ),
    t(
      "宁可让它需要时读一份长一点的文件，也不让每个 Agent 都带着一句话。",
      "A longer file read once, over a sentence every Agent carries.",
    ),
    t(
      "把某一项功能的用法写进每个 Agent 的系统提示词。",
      "A guide to one feature in the system prompt of every Agent.",
    ),
  ),
  overall(
    "structure",
    t("结构从简，不做多余抽象", "Least structure that works"),
    t(
      "每个选项和层都要有人懂、有人维护。",
      "Somebody has to know and keep every option and layer.",
    ),
    t(
      "宁可接受一个写明的小代价，也不多加一套机制。",
      "Accept a small cost that is written down over machinery that removes it.",
    ),
    t(
      "为了省一次下载，加了加载器、第二种模式和一个设置。",
      "A loader, a second mode and a setting, to save one download.",
    ),
  ),
  overall(
    "silent",
    t("错误与丢失必须可见", "Nothing fails or disappears silently"),
    t("在用户遇到问题的位置说明原因。", "What went wrong is said where you meet it."),
    t(
      "宁可明确拒绝并说明怎么办，也不悄悄猜。",
      "A plain refusal that says what to do, over a quiet guess.",
    ),
    t(
      "消息渠道收不到消息，却从不说明。",
      "A chat channel that receives nothing and never says so.",
    ),
  ),
  overall(
    "evidence",
    t("改进以实测为准", "Better means measured"),
    t(
      "同样的任务新旧各跑一遍，质量、成本、速度一起看。",
      "Old against new on the same tasks: quality, cost and speed together.",
    ),
    t(
      "用能说明问题的最便宜的证据，开始前先定上限；没量过就写「未测」。",
      'The cheapest evidence that settles it, with a limit set beforehand. The rest is "not measured".',
    ),
    t(
      "便宜的模型走同一条路，每次提交却调用最贵的。",
      "The dearest model on every push, when a cheap one takes the same path.",
    ),
  ),
  principle(
    "files",
    t("文件是唯一事实来源", "Files are the truth"),
    t(
      "决定运行的内容都在能读能改的文件里。",
      "What shapes a run is in files you can read and edit.",
    ),
    t(
      "把值明确写进文件一次，不在运行时悄悄补一个默认值。",
      "Write the value into the file once, rather than fill it in quietly at run time.",
    ),
    t(
      "文件里没有的模型设置，运行时从内置列表里补上，于是升级改变了没人动过的 Project。",
      "A missing model setting comes from a built-in list, so an upgrade changes a Project nobody edited.",
    ),
  ),
  principle(
    "limits",
    t("Agent 可改自身，不可改限制", "An Agent edits itself, never its limits"),
    t(
      "提示词和 Skill 它能改，权限和密钥不能。",
      "Prompts and Skills are its own; keys and permissions are not.",
    ),
    t(
      "限制说到做到，我们自己的命令也不例外，哪怕活儿会停下来。",
      "A limit means what it says, for our own commands too, even when work stops.",
    ),
    t(
      "只读模式里，有一条受信任的命令可以写。",
      "A read-only mode that lets one trusted command write.",
    ),
  ),
  principle(
    "engine",
    t("引擎小而中立", "The engine stays small and neutral"),
    t("引擎只管循环，能拆开的做成插件。", "The engine runs the loop; the rest is plugins."),
    t(
      "在该管这件事的那一层修，哪怕在另一个包里。",
      "Fix the layer that owns the rule, even when it is in another package.",
    ),
    t("在引擎里为某一家模型写特例。", "A special case for one provider in the engine."),
  ),
  principle(
    "once",
    t("每个事实只记录一次", "Record a fact once"),
    t("能从已有记录推出来的，不再另存。", "What the records already say is not stored again."),
    t(
      "哪里都没有、各处都在猜的事实，在源头记一次。",
      "Where every reader has to guess a fact, record it once at its source.",
    ),
    t(
      "给下一条记录已经说明的事加一个新字段。",
      "A new field for what the next record already shows.",
    ),
  ),
  principle(
    "work",
    t("不中断任务，不丢失设置", "Work and choices survive"),
    t("正在做的事、没发出的话和设置都留着。", "Running work, unsent text and settings are kept."),
    t("更新等待运行中的任务完成，不中断它。", "An update waits for running work to finish."),
    t(
      "对话还在运行，就为了新版本重启。",
      "A restart for a new version in the middle of a conversation.",
    ),
  ),
  principle(
    "break",
    t("旧格式直接弃用，重要数据迁移", "Break cleanly, migrate what people would miss"),
    t("兼容旧格式的代码需要长期维护。", "Code for an old format is carried for years."),
    t(
      "只少一点方便的，直接断开并写明怎么办；会丢数据的，迁移一次。",
      "Where little is lost, break and say what to do. Where data would be lost, migrate once.",
    ),
    t("为没人在用的旧名字留一个别名。", "An alias for a name nobody uses."),
  ),
  principle(
    "cause",
    t("定位根因，全面修复", "Fix the cause, everywhere it occurs"),
    t("只修一处，别人还会再遇到。", "Fixed in one place, the next person meets it again."),
    t(
      "宁可改动大一些、一次根除；新功能可以另开一次改动。",
      "A larger change that ends it everywhere. A new ability can wait for its own.",
    ),
    t(
      "对话里修好了显示错误，文件预览里还在。",
      "A display fault mended in the chat and left in the file preview.",
    ),
  ),
  principle(
    "quiet",
    t("界面克制且一致", "Quiet, consistent interface"),
    t("只显示要用的，同一种东西同一个样子。", "Shows what you need, and like things look alike."),
    t(
      "先照旁边的页面和大家熟悉的工具做；先删，再加。",
      "Do as the nearest page and well-known tools do. Remove before you add.",
    ),
    t("提示框里重复一遍按钮上的字。", "A tooltip that repeats the label."),
  ),
];
