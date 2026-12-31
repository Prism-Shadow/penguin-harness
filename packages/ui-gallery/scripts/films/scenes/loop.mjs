/**
 * The RSI Loop's scene: the refund support bot's first version, its evaluation with a case not
 * passed, the rule corrected, the evaluation again, and the second version in its place. It is
 * filmed as one take and shown a step at a time; `STEPS` says where each ends.
 */
import { begin, call, end, output, reply, user } from "../records.mjs";
import { exec, scene, step } from "./common.mjs";

const SESSION = "film-loop";
const EVAL = "evals/refund-rules.yaml";

const foldSidebar = (page) =>
  page.locator('button[aria-label*="收起"], button[aria-label*="Collapse"]').first();

/** The end of each step of the loop, ms. */
export const STEPS = [1000, 4000, 6500, 9200, 10_600];

const COPY = {
  zh: {
    user: "我",
    project: "客服团队",
    title: "退票客服",
    others: ["整理常见问题", "每周客诉小结", "核对改期规则"],
    ask: "做一个退票客服机器人，指标提升后再升级版本。",
    write: "编写退票客服应用",
    runFirst: "运行评测：v1",
    fix: "修正手续费规则",
    runSecond: "复测：v2",
    built: "v1 已生成。",
    finding: `v1 评测未通过。

| 评测场景 | v1 |
| --- | --- |
| 开场前一天退票 | 未通过 |
| 演出改期后退票 | 通过 |
| 两张票只退一张 | 通过 |`,
    cause: `失分原因：开场前一天退票漏收手续费。已修正规则：

\`\`\`diff
- const fee = 0;
+ const fee = days <= 1 ? policy.dayBeforeFee : 0;
\`\`\``,
    retest: `v2 复测通过。

| 评测场景 | v1 | v2 |
| --- | --- | --- |
| 开场前一天退票 | 未通过 | 通过 |
| 演出改期后退票 | 通过 | 通过 |
| 两张票只退一张 | 通过 | 通过 |`,
    upgraded: "已升级到 v2，应用已热更新。",
    fail: "开场前一天退票  FAIL\n演出改期后退票  PASS\n两张票只退一张  PASS",
    pass: "开场前一天退票  PASS\n演出改期后退票  PASS\n两张票只退一张  PASS",
  },
  en: {
    user: "Me",
    project: "Support team",
    title: "Refund bot",
    others: ["FAQ triage", "Weekly digest", "Reschedules"],
    ask: "Build a refund support bot. Upgrade it only when it scores higher.",
    write: "Write the refund support app",
    runFirst: "Evaluate v1",
    fix: "Correct the fee rule",
    runSecond: "Re-evaluate v2",
    built: "v1 is ready.",
    finding: `v1 did not pass the evaluation.

| Case | v1 |
| --- | --- |
| Refund the day before | Fail |
| Refund after a reschedule | Pass |
| Return one ticket of two | Pass |`,
    cause: `Lost point: no fee on day-before refunds. Rule corrected:

\`\`\`diff
- const fee = 0;
+ const fee = days <= 1 ? policy.dayBeforeFee : 0;
\`\`\``,
    retest: `v2 passed the retest.

| Case | v1 | v2 |
| --- | --- | --- |
| Refund the day before | Fail | Pass |
| Refund after a reschedule | Pass | Pass |
| Return one ticket of two | Pass | Pass |`,
    upgraded: "Upgraded to v2 and hot-reloaded.",
    fail: "refund the day before      FAIL\nrefund after a reschedule  PASS\nreturn one ticket of two   PASS",
    pass: "refund the day before      PASS\nrefund after a reschedule  PASS\nreturn one ticket of two   PASS",
  },
};

export default function loop({ lang, phone, now }) {
  const T = COPY[lang];
  return {
    route: `/chat/${SESSION}`,
    length: phone ? 13_000 : STEPS.at(-1),
    keys: STEPS,
    // The conversation alone: without the rail on its left and the composer under it.
    ...(phone ? {} : { clip: { x: 52, y: 0, width: 808, height: 590 } }),
    scene: scene({
      copy: T,
      id: SESSION,
      folder: "support",
      launcher: false,
      now,
      history: [
        user(T.ask),
        ...step("write", "write_file", {
          path: "app/index.html",
          content: "<!doctype html>",
          description: T.write,
        }),
        output("write", "Wrote app/index.html"),
      ],
    }),
    before: phone ? undefined : (stage) => stage.click(foldSidebar),
    play(stage) {
      const say = (ms, ...records) => stage.say(ms, SESSION, [[0, records]]);
      stage.say(150, SESSION, reply(T.built, 400));

      say(1050, ...exec("eval1", T.runFirst, `node evals/run.mjs ${EVAL} --bot v1`));
      say(1700, output("eval1", T.fail));
      stage.say(1800, SESSION, reply(T.finding, 1500));

      say(
        4050,
        begin(),
        call("fix", "edit_file", {
          path: "app/rules.js",
          old_string: "const fee = 0;",
          new_string: "const fee = days <= 1 ? policy.dayBeforeFee : 0;",
          description: T.fix,
        }),
        end(),
      );
      say(4550, output("fix", "Edited app/rules.js"));
      stage.say(4650, SESSION, reply(T.cause, 1200));

      say(6550, ...exec("eval2", T.runSecond, `node evals/run.mjs ${EVAL} --bot v2`));
      say(7300, output("eval2", T.pass));
      stage.say(7400, SESSION, reply(T.retest, 1500));

      stage.say(9300, SESSION, reply(T.upgraded, 500));
      stage.send(10_000, "status", SESSION, "idle");
    },
  };
}
