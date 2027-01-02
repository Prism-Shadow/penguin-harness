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
  "Holiday raffle",
  "Test report",
  "Plate reader",
  "Company docs",
  "Purchase approvals",
];
const COPY = { user: "Me", project: "Workbenches", title: "Workbenches", others: [] };

export default function bench({ now }) {
  const title = TITLES[Number(process.env.BENCH ?? 0)];
  return {
    route: `/chat/${SESSION}`,
    length: 0,
    scene: scene({
      copy: COPY,
      id: SESSION,
      folder: "bench",
      now,
      running: false,
      apps: [app("bench", title, "v1")],
      history: [],
    }),
    async before(stage) {
      await openApp(stage, "bench");
      await stage.click((page) => page.getByRole("button", { name: /^Full screen/ }).first());
      await stage.page.mouse.move(600, 600);
    },
    play() {},
  };
}
