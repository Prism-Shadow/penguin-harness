/**
 * The words of the cases, in both languages: what each is called, and what its picture shows, for a
 * screen reader. The words inside a workbench are its own (src/cases/<id>/strings.ts).
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";

const zh = {
  title: "典型应用场景",
  raffle: {
    name: "快速开发小程序",
    shows: "年会抽奖的大屏：转盘、中奖同事和奖项。数据为示例。",
  },
  orders: {
    name: "企业代码自动化测试",
    shows: "订单系统的测试报告：各项测试在每一轮的运行结果，以及一处失败的原因和修改。数据为示例。",
  },
  plates: {
    name: "自动模型优化与部署",
    shows: "车牌识别工作台：摄像头画面中的识别结果、训练曲线和模型版本。车牌为绘制的样本。",
  },
  wiki: {
    name: "企业知识库自动构建",
    shows: "公司文档站：目录、差旅报销页面，以及注明来源文件的回答。内容为示例。",
  },
  approval: {
    name: "网页自动化完成业务",
    shows: "采购审批工作台：Agent 在浏览器中填写申请表单，提交前由你确认。数据为示例。",
  },
};

export type CasesCopy = typeof zh;

const en: CasesCopy = {
  title: "Typical use cases",
  raffle: {
    name: "Rapid mini-app development",
    shows:
      "The big screen of a holiday raffle: the wheel, the winners, and the prizes. Sample data.",
  },
  orders: {
    name: "Automated testing for enterprise code",
    shows:
      "A test report for an order system: every test in every round, with one failure and the change that fixed it. Sample data.",
  },
  plates: {
    name: "Automated model optimization and deployment",
    shows:
      "A license plate workbench: readings in camera pictures, the training curve, and the model versions. The plates are drawn samples.",
  },
  wiki: {
    name: "Automated enterprise knowledge bases",
    shows:
      "A company docs site: the contents, the travel page, and an answer that names its source file. Sample content.",
  },
  approval: {
    name: "Business workflows through web automation",
    shows:
      "A purchasing workbench: the agent fills in a web form in its browser and waits for your confirmation. Sample data.",
  },
};

/** The section's copy in the page's language. */
export function useCasesCopy(): CasesCopy {
  return useSiteLocale().locale === "zh" ? zh : en;
}
