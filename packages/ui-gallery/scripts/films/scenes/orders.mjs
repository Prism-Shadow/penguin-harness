/** Case: an old codebase takes a new feature, is tested for stability, and a report comes back. */
import { output, reply, user } from "../records.mjs";
import { exec, scene, step } from "./common.mjs";

const SESSION = "film-orders";
const DIFF = `\`\`\`diff
-function exportOrder(id) {
-  const order = db.find(id);
-  return toCsv([order]);
+function exportOrders(ids) {
+  const orders = db.findMany(ids);
+  return toCsv(orders);
+}
+
+function exportOrder(id) {
+  return exportOrders([id]);
 }
\`\`\``;

const COPY = {
  zh: {
    user: "我",
    project: "研发团队",
    title: "订单批量导出",
    others: ["梳理旧接口", "依赖升级评估", "日志整理"],
    ask: "给旧订单系统加上批量导出，保持原有接口兼容，完成稳定性测试并给出测试报告。",
    changed: `批量导出已加入，原有调用方式保持不变：\n\n${DIFF}\n\n接下来运行稳定性测试。`,
    test: "运行稳定性测试",
    done: "稳定性测试通过，可以合并。测试报告：`test-report.html`",
  },
  en: {
    user: "Me",
    project: "Engineering",
    title: "Bulk export",
    others: ["Legacy API map", "Upgrade plan", "Log cleanup"],
    ask: "Add bulk export to our legacy order system. Keep the existing API compatible, run stability tests, and deliver a test report.",
    changed: `Bulk export is in, and existing calls work as before:\n\n${DIFF}\n\nRunning the stability tests next.`,
    test: "Run the stability tests",
    done: "The stability tests pass and the change is ready to merge. Report: `test-report.html`",
  },
};
export default function orders({ lang, phone, now }) {
  const T = COPY[lang];
  const say = (stage, ms, ...records) => stage.say(ms, SESSION, [[0, records]]);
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
      history: [
        user(T.ask),
        ...step("read", "read_file", { path: "src/orders/export.js" }),
        output("read", "export.js"),
        ...step("edit", "edit_file", { path: "src/orders/export.js" }),
      ],
    }),
    play(stage) {
      stage.hand(880, 380);
      say(stage, 250, output("edit", "Edited src/orders/export.js"));
      stage.say(400, SESSION, reply(T.changed, 1500));
      say(stage, 2200, ...exec("test", T.test, "node --test --test-concurrency=8"));
      say(stage, 4300, output("test", "All tests passed"));
      stage.say(4450, SESSION, reply(T.done, 700));
      stage.send(5250, "status", SESSION, "idle");
      stage.point(5450, (page) => page.getByText("test-report.html", { exact: true }).last(), {
        travel: 600,
      });
      // On a phone the report opens under the conversation; full screen shows all of it.
      if (phone) stage.point(7100, (page) => page.getByTestId("dock-fullscreen"), { travel: 500 });
    },
  };
}
