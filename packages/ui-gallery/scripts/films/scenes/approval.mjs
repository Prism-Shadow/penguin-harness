/** Case: the Agent opens its browser and sets up an approval in Feishu / Lark. */
import { output, reply, user } from "../records.mjs";
import { exec, scene } from "./common.mjs";

const SESSION = "film-approval";
const COPY = {
  zh: {
    user: "我",
    project: "运营团队",
    title: "采购审批",
    others: ["供应商名单", "合同归档", "会议纪要"],
    ask: "打开浏览器，在飞书中新建采购审批：直属主管审批后，转财务复核。",
    open: "打开飞书审批",
    fill: "填写并发布审批",
    page: "审批管理",
    name: "采购审批",
    done: "采购审批已发布：提交后先由直属主管审批，再转财务复核。",
  },
  en: {
    user: "Me",
    project: "Operations",
    title: "Purchase approval",
    others: ["Vendor list", "Contract files", "Meeting notes"],
    ask: "Open the browser and set up a purchase approval in Lark: the manager approves, then finance reviews.",
    open: "Open Lark Approval",
    fill: "Fill in and publish the approval",
    page: "Approval admin",
    name: "Purchase request",
    done: "The purchase approval is published. Requests go to the manager first, then to finance.",
  },
};

export default function approval({ lang, phone, now }) {
  const T = COPY[lang];
  // The page is of our own making, so it stands under an address nobody has.
  const site = "https://approval.example.com";
  const url = `${site}/${lang}/new`;
  const tab = {
    id: 1,
    sessionId: SESSION,
    url,
    title: T.page,
    loading: false,
    canGoBack: false,
    canGoForward: false,
  };
  const say = (stage, ms, ...records) => stage.say(ms, SESSION, [[0, records]]);
  return {
    route: `/chat/${SESSION}`,
    length: 11_000,
    scene: scene({
      copy: T,
      id: SESSION,
      folder: "operations",
      launcher: false,
      now,
      browser: true,
      sites: { [site]: "approval/index.html" },
      history: [user(T.ask), ...exec("open", T.open, `penguin browser open ${url}`)],
    }),
    play(stage) {
      stage.hand(700, 330);
      const news = (ms, event) => stage.send(ms, "browser", event);
      news(400, {
        type: "builtin_browser_open",
        requestId: "film",
        url,
        activate: true,
        sessionId: SESSION,
      });
      news(500, { type: "builtin_browser_tabs", tabs: [tab], activeTabId: 1, backend: "builtin" });
      news(520, {
        type: "builtin_browser_control",
        backend: "builtin",
        sessionId: SESSION,
        lease: { sessionId: SESSION, tabIds: [1], control: "agent", allowWhileDriving: false },
      });
      say(stage, 1300, output("open", T.page));
      say(stage, 1400, ...exec("fill", T.fill, "penguin browser run approval-steps.js"));
      // On a phone the browser comes up under the conversation; full screen shows all of the form.
      if (phone) stage.point(1150, (page) => page.getByTestId("dock-fullscreen"), { travel: 200 });
      stage.agent(1700, SESSION, "#name");
      stage.agentTypes(2400, SESSION, "#name", T.name, 800);
      stage.agent(3600, SESSION, "#add");
      stage.agent(4900, SESSION, "#add");
      stage.agent(6200, SESSION, "#publish");
      say(stage, 7200, output("fill", "published"));
      news(7300, {
        type: "builtin_browser_control",
        backend: "builtin",
        sessionId: SESSION,
        lease: null,
      });
      stage.say(7350, SESSION, reply(T.done, 1100));
      stage.send(8500, "status", SESSION, "idle");
    },
  };
}
