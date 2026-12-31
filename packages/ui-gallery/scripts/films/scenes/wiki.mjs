/** Case: company files become a docs site, and a question in the chat is answered from it. */
import { assistant, output, reply, user } from "../records.mjs";
import { app } from "../stage.mjs";
import { exec, inApp, openApp, scene } from "./common.mjs";

const SESSION = "film-wiki";
const COPY = {
  zh: {
    user: "我",
    project: "公司文档",
    title: "公司知识库",
    others: ["入职资料整理", "制度更新", "术语表"],
    ask: "读取公司文件，整理成精简的知识库，并生成可检索的文档站，供后续对话查询。",
    built: "文档站已上线，知识库检索已启用。后续对话会先查询知识库，并注明来源文件。",
    question: "出差住宿怎么报销？",
    search: "检索知识库",
    answer: "住宿费凭发票报销。返回后提交报销单，由主管审批后转财务。\n\n来源：`差旅制度.docx`",
  },
  en: {
    user: "Me",
    project: "Company docs",
    title: "Company wiki",
    others: ["Onboarding pack", "Policy updates", "Glossary"],
    ask: "Read our company files, condense them into a lean knowledge base, and build a searchable docs site that later chats can query.",
    built:
      "The docs site is live and knowledge base search is on. Later chats will check it first and name the source file.",
    question: "How do I expense a hotel?",
    search: "Search the knowledge base",
    answer:
      "Keep the receipt and file an expense report when you're back. Your manager approves it, then finance.\n\nSource: `Travel policy.docx`",
  },
};

export default function wiki({ lang, now }) {
  const T = COPY[lang];
  return {
    route: `/chat/${SESSION}`,
    length: 9000,
    scene: scene({
      copy: T,
      id: SESSION,
      folder: "handbook",
      now,
      running: false,
      apps: [app("wiki", "Company docs", "公司文档", "v1", `&lang=${lang}`)],
      history: [user(T.ask), assistant(T.built)],
    }),
    before: (stage) => openApp(stage, "wiki"),
    play(stage) {
      stage.hand(560, 440);
      stage.point(250, (page) => page.locator('[data-slot="composer"] textarea').first(), {
        travel: 480,
      });
      stage.type(950, T.question, 1000);
      stage.press(2150, "Enter");
      stage.say(2500, SESSION, [
        [0, exec("search", T.search, `node wiki/search.mjs "${T.question}"`)],
        [800, [output("search", "wiki/travel.md")]],
      ]);
      stage.say(3450, SESSION, reply(T.answer, 1400));
      stage.send(5000, "status", SESSION, "idle");
      stage.point(5300, inApp("wiki", "nav button:nth-child(2)"), { travel: 640 });
    },
  };
}
