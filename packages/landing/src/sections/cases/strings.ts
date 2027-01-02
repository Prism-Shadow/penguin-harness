/**
 * The words of the cases, in both languages: what each is called, and what its picture shows, for a
 * screen reader. A workbench itself speaks
 * English in either (src/cases/<id>/strings.ts).
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";

const zh = {
  title: "典型应用场景",
  raffle: {
    name: "快速开发小程序",
    shows:
      "公司节日派对抽奖的大屏：写满姓名的圆环、大奖得主、三档奖品和获奖祝贺片。界面为英文，数据为示例。",
  },
  orders: {
    name: "企业代码自动化测试",
    shows:
      "商店订单系统的测试报告：各项测试在每一轮的运行结果，以及一处失败的原因和修改。界面为英文，数据为示例。",
  },
  plates: {
    name: "自动模型优化与部署",
    shows: "车牌识别工作台：合成图片中美式车牌的识别结果、训练曲线和模型版本。界面为英文。",
  },
  wiki: {
    name: "企业知识库自动构建",
    shows: "公司员工手册网站：目录、差旅报销页面，以及注明来源文件的回答。界面为英文，内容为示例。",
  },
  approval: {
    name: "网页自动化完成业务",
    shows:
      "桌面浏览器中的企业采购网站：Agent 正在填写采购申请，提交前由你确认。界面为英文，数据为示例。",
  },
};

export type CasesCopy = typeof zh;

const en: CasesCopy = {
  title: "Typical use cases",
  raffle: {
    name: "Rapid mini-app development",
    shows:
      "The big screen of a holiday party raffle: rings of names, the grand prize winner, three prizes, and the winners’ film. Sample data.",
  },
  orders: {
    name: "Automated testing for enterprise code",
    shows:
      "A test report for a store’s order system: every test in every round, with one failure and the change that fixed it. Sample data.",
  },
  plates: {
    name: "Automated model optimization and deployment",
    shows:
      "A license plate workbench: US-style plates read in synthetic pictures, the training curve, and the model versions.",
  },
  wiki: {
    name: "Automated enterprise knowledge bases",
    shows:
      "A company handbook site: the contents, the travel page, and an answer that names its source file. Sample content.",
  },
  approval: {
    name: "Business workflows through web automation",
    shows:
      "A company’s purchasing site in a desktop browser: the agent fills in a purchase request and waits for your confirmation. Sample data.",
  },
};

/** The section's copy in the page's language. */
export function useCasesCopy(): CasesCopy {
  return useSiteLocale().locale === "zh" ? zh : en;
}
