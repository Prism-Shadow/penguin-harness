/** Case: an old codebase has a new feature; its tests run in the open, and a report comes back. */
import { assistant, printed, reply, user } from "../records.mjs";
import { exec, scene } from "./common.mjs";

const SESSION = "film-orders";
const COPY = {
  zh: {
    user: "我",
    project: "研发团队",
    title: "订单系统测试",
    others: ["梳理旧接口", "依赖升级评估", "日志整理"],
    ask: "旧订单系统刚加上批量导出。请自动测试新功能、原有接口和稳定性，并给出测试报告。",
    plan: "测试用例已生成，开始运行。",
    test: "运行自动化测试",
    lines: [
      "✓ 批量导出 > 导出内容与订单一致",
      "✓ 批量导出 > 空选择只返回表头",
      "✓ 原有接口 > 单笔导出结果不变",
      "✓ 原有接口 > 返回结构不变",
      "✓ 稳定性 > 重复请求不产生重复文件",
      "✓ 稳定性 > 并发导出结果一致",
    ],
    done: "测试全部通过，可以合并。测试报告：`test-report.html`",
  },
  en: {
    user: "Me",
    project: "Engineering",
    title: "Order system tests",
    others: ["Legacy API map", "Upgrade plan", "Log cleanup"],
    ask: "Our legacy order system just got bulk export. Test the new feature, the existing API, and stability, then deliver a test report.",
    plan: "The test cases are written. Running them now.",
    test: "Run the automated tests",
    lines: [
      "✓ bulk export > rows match the orders",
      "✓ bulk export > empty selection",
      "✓ existing API > same single export",
      "✓ existing API > same response",
      "✓ stability > no duplicate files",
      "✓ stability > concurrent exports",
    ],
    done: "All tests pass and the change is ready to merge. Report: `test-report.html`",
  },
};

export default function orders({ lang, phone, now }) {
  const T = COPY[lang];
  return {
    route: `/chat/${SESSION}`,
    length: 9500,
    scene: scene({
      copy: T,
      id: SESSION,
      folder: "orders",
      launcher: false,
      now,
      media: { "test-report.html": `orders/report-${lang}.html` },
      history: [user(T.ask), assistant(T.plan), ...exec("test", T.test, "npm test")],
    }),
    // The step and its command stand open, as a person left them.
    async before(stage) {
      await stage.click((page) => page.getByText(T.test).first());
      // Away from the row, whose hint would lie over the next one.
      await stage.page.mouse.move(8, 400);
      await stage.click((page) => page.getByText(T.test).last());
    },
    play(stage) {
      stage.hand(700, 380);
      stage.say(500, SESSION, printed("test", T.lines, 3300));
      stage.say(4400, SESSION, reply(T.done, 700));
      stage.send(5200, "status", SESSION, "idle");
      stage.point(5450, (page) => page.getByText("test-report.html", { exact: true }).last(), {
        travel: 600,
      });
      // On a phone the report opens under the conversation; full screen shows all of it.
      if (phone) stage.point(7100, (page) => page.getByTestId("dock-fullscreen"), { travel: 500 });
    },
  };
}
