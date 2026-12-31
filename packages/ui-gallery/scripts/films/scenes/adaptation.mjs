/**
 * The home page's scene on models and chat apps: a question comes in from a chat app, the
 * conversation answers it, its model is switched in the middle, and the next question is answered
 * by the other model. The window is as narrow as the page shows it; the page draws the chat app and the
 * model beside it, on the seconds of
 * packages/landing/src/sections/adapters/run.ts.
 */
import { output, reply, user } from "../records.mjs";
import { exec, scene } from "./common.mjs";

const SESSION = "film-adaptation";
const FROM = { provider: "deepseek", modelId: "deepseek-flash", window: 1_000_000 };
const TO = { provider: "anthropic", modelId: "claude-opus-5-5", window: 1_000_000 };
/** Switching asks for the model by a word of its name. */
const FIND = "opus 5.5";

const COPY = {
  zh: {
    user: "我",
    project: "客服团队",
    title: "客户反馈",
    others: ["每周客诉小结", "常见问题更新", "安装说明修订"],
    first: "把今天的客户反馈按主题归类",
    read: "读取今天的客户反馈",
    themes:
      "已归为三类：\n\n- **配送**：希望可选送达时段\n- **退款**：不清楚到账进度\n- **安装**：说明书缺少图示",
    second: "起草一份给物流团队的改进建议",
    plan: "**配送改进建议**\n\n1. 下单时可选送达时段\n2. 发货当天确认送达时间\n3. 改期后自动通知客户",
  },
  en: {
    user: "Me",
    project: "Support team",
    title: "Customer feedback",
    others: ["Weekly digest", "FAQ update", "Setup guide"],
    first: "Sort today's customer feedback by topic",
    read: "Read today's feedback",
    themes:
      "Three topics:\n\n- **Delivery**: want a time slot\n- **Refunds**: status unclear\n- **Setup**: needs pictures",
    second: "Draft suggestions for the logistics team",
    plan: "**Delivery suggestions**\n\n1. Offer time slots at checkout\n2. Confirm the time at dispatch\n3. Notify customers of changes",
  },
};

const event = (payload) => ({ timestamp: "", type: "event_msg", payload });
/** The head of a context: the model it runs on. */
const context = ({ provider, modelId, window }) => ({
  timestamp: "",
  type: "session_meta",
  payload: {
    session_id: SESSION,
    provider,
    model_id: modelId,
    model_context_window: window,
    system_prompt: "",
    agent_state: "/home/demo/.penguin/data/projects/demo/agents/default_agent/agent_state",
    workspace: "/home/demo/projects/support",
    source: "user",
  },
});

const modelPicker = (page) =>
  page.getByRole("button", { name: /^(选择模型|Select model|Choose a? ?model)/ }).last();

export default function adaptation({ lang, phone, now }) {
  const T = COPY[lang];
  const opening = scene({
    copy: T,
    id: SESSION,
    folder: "support",
    now,
    running: false,
    history: [],
  });
  opening.sessions[0].row.thinkingLevel = "high";
  opening.launcher = false;
  return {
    route: `/chat/${SESSION}`,
    length: 13_600,
    scene: opening,
    play(stage) {
      const say = (ms, ...records) => stage.say(ms, SESSION, [[0, records]]);
      const state = (ms, value) => stage.send(ms, "status", SESSION, value);
      stage.hand(phone ? 300 : 430, phone ? 420 : 330);

      state(900, "running");
      say(900, context(FROM), user(T.first));
      say(1200, ...exec("read", T.read, "ls feedback/today"));
      say(1900, output("read", "delivery.md\nrefunds.md\nsetup.md"));
      stage.say(2000, SESSION, reply(T.themes, 1300));
      state(3400, "idle");

      stage.point(4100, modelPicker);
      stage.type(5000, FIND, 420);
      stage.point(5500, (page) => page.getByRole("option", { name: /Opus 5\.5/ }).first(), {
        travel: 420,
      });
      stage.point(6350, (page) => page.getByRole("dialog").getByRole("button").last(), {
        travel: 460,
      });

      state(7100, "compacting");
      say(
        7100,
        event({
          type: "compaction_begin",
          reason: "manual",
          mode: "summarize",
          context: 0,
          turns: 1,
        }),
      );
      say(
        8100,
        event({ type: "compaction_end", reason: "manual", mode: "summarize", status: "completed" }),
        context(TO),
      );
      state(8150, "idle");

      // Out of the way of what is read next.
      if (!phone)
        stage.point(7300, (page) => page.locator("textarea").last(), {
          click: false,
          at: [0.5, 9],
        });

      state(9400, "running");
      say(9400, user(T.second));
      stage.say(9900, SESSION, reply(T.plan, 1700));
      state(11_700, "idle");
    },
  };
}
