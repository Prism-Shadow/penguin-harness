/**
 * The words of the cases, in both languages: what each case is called, one line on it, and what
 * its film shows, for a screen reader. The words inside a film belong to its scene
 * (packages/ui-gallery/scripts/films/scenes).
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";

const zh = {
  title: "典型应用场景",
  subtitle: "从应用开发、模型训练到流程自动化，覆盖完整交付过程。",
  demo: "演示",
  play: "播放：",
  pause: "暂停：",
  raffle: {
    name: "年会抽奖",
    line: "开发抽奖小程序，并为中奖同事生成祝贺视频。",
    shows: "PenguinHarness 中，抽奖小程序在对话旁打开，转盘停在一等奖，随后播放生成的祝贺视频。",
  },
  orders: {
    name: "旧系统升级",
    line: "为旧代码增加新功能，自动完成稳定性测试并给出测试报告。",
    shows: "PenguinHarness 中，Agent 给出批量导出的代码改动，运行稳定性测试，并打开测试报告。",
  },
  plates: {
    name: "车牌识别模型",
    line: "训练可在 CPU 上推理的专用小模型，根据误读样本持续改进。",
    shows:
      "PenguinHarness 中，初版模型将车牌中的 B 误读为 8；加入误读样本重新训练后，v2 识别正确。",
  },
  wiki: {
    name: "公司知识库",
    line: "将公司文件整理为精简的知识库与文档站，对话中可随时检索。",
    shows: "PenguinHarness 中，文档站在对话旁打开；Agent 检索知识库后回答问题，并注明来源文件。",
  },
  approval: {
    name: "飞书审批流程",
    line: "自动操作浏览器，在飞书中创建采购审批。",
    shows: "PenguinHarness 中，Agent 在内置浏览器里填写采购审批，添加两级审批人并发布。",
  },
};

export type CasesCopy = typeof zh;

const en: CasesCopy = {
  title: "Typical use cases",
  subtitle: "App development, model training and workflow automation, from request to delivery.",
  demo: "Demo",
  play: "Play: ",
  pause: "Pause: ",
  raffle: {
    name: "Holiday party raffle",
    line: "Build a raffle app, then generate a video to congratulate the winners.",
    shows:
      "In PenguinHarness, a raffle app opens beside the conversation, its wheel stops on the grand prize, and the generated congratulation video plays.",
  },
  orders: {
    name: "Legacy code upgrade",
    line: "Add a feature to an old codebase, run stability tests, and deliver a test report.",
    shows:
      "In PenguinHarness, the agent shows the code change for bulk export, runs the stability tests, and the test report opens.",
  },
  plates: {
    name: "License plate model",
    line: "Train a small specialized model that runs on a CPU and improves from its misreads.",
    shows:
      "In PenguinHarness, the first model reads the B on a plate as an 8. After retraining on the misread samples, v2 reads it correctly.",
  },
  wiki: {
    name: "Company knowledge base",
    line: "Condense company files into a knowledge base with a docs site that every chat can search.",
    shows:
      "In PenguinHarness, the docs site is open beside the conversation. The agent searches the knowledge base, answers a question, and names the source file.",
  },
  approval: {
    name: "Lark approval workflow",
    line: "Operate the browser to create a purchase approval in Lark.",
    shows:
      "In PenguinHarness, the agent fills in a purchase approval in the built-in browser, adds two approvers, and publishes it.",
  },
};

/** The section's copy in the page's language. */
export function useCasesCopy(): CasesCopy {
  return useSiteLocale().locale === "zh" ? zh : en;
}
