/**
 * The dock's strip over one of the home page's workbenches, opened full in the app. Only still
 * pictures are made of it; the workbenches themselves are live in the page (packages/landing:
 * src/cases, sections/cases). `BENCH` is its number in the order of the page:
 *
 *   BENCH=0 node scripts/films/film.mjs bench --out <dir> --size 1184x700 --still 0
 */
import { app } from "../stage.mjs";
import { openApp, scene } from "./common.mjs";

const SESSION = "film-bench";
const TITLES = [
  ["Holiday raffle", "年会抽奖"],
  ["Test report", "测试报告"],
  ["Plate reader", "车牌识别"],
  ["Company docs", "公司文档"],
  ["Purchase approvals", "采购审批"],
];
const COPY = {
  zh: { user: "我", project: "工作台", title: "工作台", others: [] },
  en: { user: "Me", project: "Workbenches", title: "Workbenches", others: [] },
};

export default function bench({ lang, now }) {
  const [title, titleZh] = TITLES[Number(process.env.BENCH ?? 0)];
  return {
    route: `/chat/${SESSION}`,
    length: 0,
    scene: scene({
      copy: COPY[lang],
      id: SESSION,
      folder: "bench",
      now,
      running: false,
      apps: [app("bench", title, titleZh, "v1")],
      history: [],
    }),
    async before(stage) {
      await openApp(stage, "bench");
      await stage.click((page) =>
        page.getByRole("button", { name: /^(全屏|Full screen)/ }).first(),
      );
      await stage.page.mouse.move(600, 600);
    },
    play() {},
  };
}
