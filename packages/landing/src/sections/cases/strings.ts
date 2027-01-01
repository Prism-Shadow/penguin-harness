/**
 * The words of the cases, in both languages: what each case is called, and what
 * its film shows, for a screen reader. The words inside a film belong to its scene
 * (packages/ui-gallery/scripts/films/scenes).
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";

const zh = {
  title: "典型应用场景",
  play: "播放：",
  pause: "暂停：",
  raffle: {
    name: "快速开发小程序",
    shows:
      "PenguinHarness 录屏（演示数据）：抽奖小程序在对话旁打开，转盘停在一等奖，随后播放生成的祝贺视频。",
  },
  orders: {
    name: "企业代码自动化测试",
    shows:
      "PenguinHarness 录屏（演示数据）：Agent 逐项运行批量导出、原有接口和稳定性测试，全部通过后打开测试报告。",
  },
  plates: {
    name: "自动模型优化与部署",
    shows:
      "PenguinHarness 录屏（演示数据）：v1 将一个车牌样本中的 B 误读为 8，重新训练后 v2 在样本上全部识别正确；模型导出为 CPU 版本并部署后，识别服务返回结果。",
  },
  wiki: {
    name: "企业知识库自动构建",
    shows:
      "PenguinHarness 录屏（演示数据）：文档站在对话旁打开；Agent 检索知识库后回答问题，并注明来源文件。",
  },
  approval: {
    name: "网页自动化完成业务",
    shows:
      "PenguinHarness 录屏（演示数据）：Agent 在内置浏览器里填写采购审批，添加两级审批人并发布。",
  },
};

export type CasesCopy = typeof zh;

const en: CasesCopy = {
  title: "Typical use cases",
  play: "Play: ",
  pause: "Pause: ",
  raffle: {
    name: "Rapid mini-app development",
    shows:
      "A film of PenguinHarness with staged data: a raffle app opens beside the conversation, its wheel stops on the grand prize, and the generated congratulation video plays.",
  },
  orders: {
    name: "Automated testing for enterprise code",
    shows:
      "A film of PenguinHarness with staged data: the agent runs the tests for bulk export, the existing API, and stability one by one. All pass, and the test report opens.",
  },
  plates: {
    name: "Automated model optimization and deployment",
    shows:
      "A film of PenguinHarness with staged data: v1 reads the B on one sample plate as an 8. After retraining, v2 reads every sample correctly. The model is exported for CPU and deployed, and the service answers.",
  },
  wiki: {
    name: "Automated enterprise knowledge bases",
    shows:
      "A film of PenguinHarness with staged data: the docs site is open beside the conversation. The agent searches the knowledge base, answers a question, and names the source file.",
  },
  approval: {
    name: "Business workflows through web automation",
    shows:
      "A film of PenguinHarness with staged data: the agent fills in a purchase approval in the built-in browser, adds two approvers, and publishes it.",
  },
};

/** The section's copy in the page's language. */
export function useCasesCopy(): CasesCopy {
  return useSiteLocale().locale === "zh" ? zh : en;
}
