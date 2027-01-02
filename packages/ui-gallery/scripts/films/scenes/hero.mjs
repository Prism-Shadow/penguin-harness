/**
 * The home page's first scene: a refund support bot is asked for, runs beside the conversation,
 * fails the evaluation on one refund rule, and comes back as its second version.
 */
import { begin, call, end, output, reply, user } from "../records.mjs";
import { app } from "../stage.mjs";
import {
  appTile,
  exec,
  inApp,
  launcher,
  launcherApps,
  openApp,
  panel,
  scene,
  step,
} from "./common.mjs";

const SESSION = "film-refunds";
const EVAL = "evals/refund-rules.yaml";

const T = {
  user: "Me",
  project: "Support team",
  title: "Refund bot",
  others: ["FAQ triage", "Weekly digest", "Reschedules"],
  ask: "Build a refund support bot. Evaluate it against the latest refund policy, keep improving it, and upgrade only when it scores higher.",
  read: "Read the latest refund policy",
  write: "Write the refund support app",
  runFirst: "Evaluate v1",
  runSecond: "Re-evaluate v2",
  built: "v1 is live in the App Center. Next, I'll evaluate it against the latest refund policy.",
  finding: `Evaluation failed: v1 leaves out the fee on day-before refunds.

| Case | v1 |
| --- | --- |
| Refund the day before | Fail |
| Refund after a reschedule | Pass |
| Return one ticket of two | Pass |

Fixing the rule and adding a regression case.`,
  outcome: `Re-evaluation passed. Upgraded to v2.

| Case | v1 | v2 |
| --- | --- | --- |
| Refund the day before | Fail | Pass |
| Refund after a reschedule | Pass | Pass |
| Return one ticket of two | Pass | Pass |`,
  fail: "refund the day before      FAIL  expected a fee, got a full refund\nrefund after a reschedule  PASS\nreturn one ticket of two   PASS",
  pass: "refund the day before      PASS\nrefund after a reschedule  PASS\nreturn one ticket of two   PASS",
};

export default function hero({ phone, now }) {
  const bot = (rev) => app("refunds", "Refund support", rev);
  const evaluate = (round) =>
    exec(
      `eval${round}`,
      round === "1" ? T.runFirst : T.runSecond,
      `node evals/run.mjs ${EVAL} --bot v${round}`,
    );
  // On a phone the bot is up sooner, since there is no launcher to go through.
  const later = (ms) => ms - (phone ? 1650 : 0);
  const question = inApp("refunds", ".ask button");
  return {
    route: `/chat/${SESSION}`,
    length: later(13_200),
    scene: scene({
      copy: T,
      id: SESSION,
      folder: "support",
      launcher: phone ? false : undefined,
      now,
      history: [
        user(T.ask),
        ...step("rules", "read_file", { path: "policy/refunds.md", description: T.read }),
        output("rules", "# Refund policy"),
        ...step("write", "write_file", { path: "app/index.html", content: "<!doctype html>" }),
      ],
      apps: phone ? [bot("v1")] : [],
    }),
    // On a phone the app waits in the panel, which one tap brings up under the conversation.
    before: phone
      ? async (stage) => {
          await openApp(stage, "refunds");
          await stage.click(panel);
        }
      : undefined,
    play(stage) {
      const say = (ms, ...records) => stage.say(ms, SESSION, [[0, records]]);
      const tell = (ms, text, length) => stage.say(ms, SESSION, reply(text, length));
      stage.hand(640, 430);
      say(phone ? 100 : 350, output("write", "Wrote app/index.html"));
      stage.send(phone ? 150 : 500, "app", bot("v1"));
      tell(phone ? 200 : 600, T.built, phone ? 750 : 900);
      say(phone ? 1050 : 1650, ...evaluate("1"));
      if (phone) {
        stage.point(1250, panel, { travel: 300 });
      } else {
        stage.point(1300, launcher);
        stage.point(2150, launcherApps, { travel: 420 });
        stage.point(3150, appTile("refunds"), { travel: 460 });
      }
      stage.point(later(4350), question, { travel: 500 });

      say(later(5700), output("eval1", T.fail));
      tell(later(5850), T.finding, 1000);
      say(
        later(7000),
        begin(),
        call("fix", "edit_file", {
          path: "app/rules.js",
          old_string: "fee: 0",
          new_string: "fee: daysToShow <= 1 ? policy.dayBeforeFee : 0",
        }),
        end(),
      );
      say(later(7500), output("fix", "Edited app/rules.js"));
      say(later(7600), ...evaluate("2"));
      say(later(8500), output("eval2", T.pass));
      stage.send(later(8550), "app", bot("v2"));
      tell(later(8650), T.outcome, 1300);
      stage.point(later(9200), question, { travel: 480 });
      stage.point(later(11_050), inApp("refunds", ".order button"), { travel: 460 });
      stage.send(later(10_100), "status", SESSION, "idle");
    },
  };
}
