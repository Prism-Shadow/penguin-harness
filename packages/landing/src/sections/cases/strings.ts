/**
 * The copy of the cases section, in both languages: what each case is called, what its visitor
 * says, the beats of the work, what the picture shows in words, and the words inside the picture.
 *
 * Every company, file, person and plate here is made up and looks it: 示 is no region a Chinese
 * plate can carry, and the US one says DEMO.
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";

const zh = {
  title: "典型应用场景",
  subtitle: "从应用开发、模型训练到流程自动化，覆盖完整交付过程。",
  tabs: "选择应用场景",
  demo: "演示",
  /** Read before the sentence, for a screen reader. */
  youSay: "用户输入：",

  raffle: {
    name: "年会抽奖",
    say: "做一个公司年会抽奖小程序，再用 AI 助手给中奖的同事生成一段祝贺视频。",
    beats: ["开发抽奖小程序", "启动应用并抽奖", "生成祝贺视频"],
    result: "抽奖小程序的转盘停在一等奖，旁边是已生成的祝贺视频。",
    art: { app: "年会抽奖", won: "抽中一等奖", video: "祝贺视频", cheer: "恭喜中奖！" },
  },
  legacy: {
    name: "老代码升级",
    say: "给这套老系统加上批量导出，原来的功能不能坏。自动测试跑稳了，给我一份测试报告。",
    beats: ["分析现有代码", "增加批量导出功能", "反复测试并生成报告"],
    result: "代码改动增加了批量导出并保留旧接口，测试报告中的各项均已通过。",
    art: {
      keep: "旧接口保持兼容",
      report: "测试报告",
      rows: ["批量导出", "旧接口", "原有功能", "反复运行"],
      verdict: "运行稳定，可以合并",
    },
  },
  plate: {
    name: "车牌识别",
    say: "训练一个识别车牌号的小模型，普通 CPU 就能跑，再让它自我进化，把准确率提上去。",
    beats: ["整理样本并训练小模型", "在 CPU 上完成识别", "通过自进化修正误读"],
    result: "小模型在 CPU 上识别车牌，自进化后修正了初版误读的字符。",
    art: {
      photo: "停车场入口",
      plate: "示A6K8B2",
      misread: "示A6K882",
      first: "初版",
      evolved: "自进化后",
    },
  },
  wiki: {
    name: "公司知识库",
    say: "读一遍公司文件，整理成精简的知识库，做成前后端齐全的文档站，以后每次对话都能查到。",
    beats: ["读取公司文件", "生成知识库与文档站", "在对话中检索引用"],
    result: "公司文件整理为文档站，对话中的回答引用其中一页，并标注来源文件。",
    art: {
      files: ["差旅制度.docx", "请假流程.pdf", "报销标准.xlsx"],
      store: "知识库",
      site: "公司文档站",
      search: "搜索文档",
      pages: ["差旅报销", "请假", "入职"],
      facts: ["出差前先提交申请", "住宿凭发票报销"],
      ask: "出差住宿怎么报销？",
      answer: "凭发票报销，回来后提交报销单。",
      source: "差旅制度.docx",
    },
  },
  approval: {
    name: "飞书审批",
    say: "打开浏览器，在飞书里建一个采购审批：先主管批，再到财务。",
    beats: ["打开飞书审批", "填写审批表单", "设置审批人，确认后发布"],
    result: "浏览器中的飞书审批页面，Agent 已填写采购审批的表单与审批人，流程已发布。",
    art: {
      address: "feishu.cn",
      page: "新建审批",
      nameLabel: "审批名称",
      name: "采购审批",
      fieldsLabel: "表单内容",
      fields: ["采购物品", "金额", "附件"],
      flowLabel: "审批流程",
      flow: ["提交人", "主管", "财务"],
      publish: "发布",
      published: "已发布",
      cursor: "Agent",
    },
  },
};

export type CasesCopy = typeof zh;

const en: CasesCopy = {
  title: "Typical use cases",
  subtitle: "App development, model training and workflow automation, from request to delivery.",
  tabs: "Choose a use case",
  demo: "Demo",
  youSay: "Prompt: ",

  raffle: {
    name: "Party raffle",
    say: "Build a raffle app for our holiday party, then have the AI assistant make a video to congratulate the winner.",
    beats: ["Build the raffle app", "Run it and draw a winner", "Generate the video"],
    result:
      "A raffle app whose wheel has stopped on the grand prize, beside a finished congratulation video.",
    art: {
      app: "Holiday raffle",
      won: "Grand prize!",
      video: "Winner video",
      cheer: "Congratulations!",
    },
  },
  legacy: {
    name: "Legacy code",
    say: "Add bulk export to this old codebase without breaking anything. Run the tests until they're stable, then send me a report.",
    beats: ["Analyze the existing code", "Add bulk export", "Run repeated tests and report"],
    result:
      "A code change that adds bulk export and keeps the old call working, with a test report in which every check passed.",
    art: {
      keep: "old callers supported",
      report: "Test report",
      rows: ["Bulk export", "Old callers", "Other features", "Repeated runs"],
      verdict: "Stable, ready to merge",
    },
  },
  plate: {
    name: "Plate reader",
    say: "Train a small model to read license plates. It has to run on a regular CPU, and I want it to keep improving its own accuracy.",
    beats: [
      "Prepare samples and train the model",
      "Read plates on a CPU",
      "Correct misreads by self-evolution",
    ],
    result:
      "A small model reads a license plate on a CPU. Self-evolution corrects the character the first version misread.",
    art: {
      photo: "Garage entrance",
      plate: "DEMO8B2",
      misread: "DEMO882",
      first: "First version",
      evolved: "After self-evolution",
    },
  },
  wiki: {
    name: "Company wiki",
    say: "Read our company files and boil them down to a lean knowledge base. Give it a docs site, front end and back end, and look things up there in every chat.",
    beats: ["Read the company files", "Build the wiki and its site", "Cite it in conversations"],
    result:
      "Company files organized into a docs site. An answer in a conversation cites one of its pages and names the source file.",
    art: {
      files: ["Travel policy.docx", "Time off.pdf", "Expenses.xlsx"],
      store: "Knowledge base",
      site: "Company docs",
      search: "Search docs",
      pages: ["Travel", "Time off", "Onboarding"],
      facts: ["Get trips approved first", "Hotels need a receipt"],
      ask: "How do I expense a hotel?",
      answer: "Keep the receipt and file a report when you're back.",
      source: "Travel policy.docx",
    },
  },
  approval: {
    name: "Lark approval",
    say: "Open the browser and set up a purchase approval in Lark. The manager signs off first, then finance.",
    beats: ["Open Lark Approval", "Complete the form", "Set approvers, publish once confirmed"],
    result:
      "Lark Approval in a browser. The agent has completed the purchase form and its approvers, and the approval is published.",
    art: {
      address: "larksuite.com",
      page: "New approval",
      nameLabel: "Name",
      name: "Purchase request",
      fieldsLabel: "Form",
      fields: ["Item", "Amount", "Attachment"],
      flowLabel: "Approvers",
      flow: ["Requester", "Manager", "Finance"],
      publish: "Publish",
      published: "Published",
      cursor: "Agent",
    },
  },
};

/** The section's copy in the page's language. */
export function useCasesCopy(): CasesCopy {
  return useSiteLocale().locale === "zh" ? zh : en;
}
