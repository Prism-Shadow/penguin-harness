/**
 * The home page's Harness OS scene: one sentence makes a racing game, three more change it while
 * it runs. The film stops before every sentence with the next one written in the composer; the
 * game itself is the page's own and lies over the dock (packages/landing: sections/harness-os).
 *
 * `MARKS` are the moments the page goes by; keep them equal to its story.ts.
 */
import { assistant, begin, call, end, output, reply, user } from "../records.mjs";
import { app } from "../stage.mjs";
import { appTile, launcher, launcherApps, openApp, scene } from "./common.mjs";

const SESSION = "film-racer";

/**
 * Ends of the four parts, ms: here the next sentence stands in the composer, unsent. On a phone the
 * game is there from the start, open under the conversation.
 */
const MARKS = [5600, 8800, 12_000, 14_600];
const PHONE_START = 4800;

const COPY = {
  zh: {
    user: "我",
    project: "小游戏",
    title: "夜间赛车",
    others: ["像素风平台跳跃", "节奏点击", "关卡编辑器"],
    asks: [
      "做一个夜间城市赛车游戏",
      "下一场大雨，路面要有倒影",
      "加一辆对手赛车，和我抢第一",
      "再加一个氮气加速",
    ],
    write: "编写赛车游戏",
    edits: ["加入雨天与路面倒影", "加入对手赛车", "加入氮气加速"],
    replies: [
      "应用已生成，可在应用中心打开并直接试玩。",
      "已热更新到 v2：大雨和路面倒影已生效，比赛接着跑。",
      "已热更新到 v3：对手赛车已进入赛道，左上角显示名次。",
      "已热更新到 v4：按空格键或点按按钮启动氮气加速。",
    ],
  },
  en: {
    user: "Me",
    project: "Mini games",
    title: "Night racer",
    others: ["Pixel platformer", "Rhythm tapper", "Level editor"],
    asks: [
      "Make a racing game through a city at night",
      "Let it pour, with reflections on the road",
      "Add a rival car that fights me for first place",
      "Now add a turbo boost",
    ],
    write: "Write the racing game",
    edits: ["Add rain and reflections", "Add a rival car", "Add the turbo"],
    replies: [
      "The app is ready. Open it from the App Center and play.",
      "Hot-reloaded to v2: rain and reflections are in, and the race goes on.",
      "Hot-reloaded to v3: the rival is on the track, and your position shows at the top left.",
      "Hot-reloaded to v4: press Space or the button to fire the turbo.",
    ],
  },
};

/** While the agent works the same button stops it. */
const sendButton = (page) =>
  page
    .locator('[data-slot="composer"]')
    .getByRole("button", { name: /^(发送|Send|停止|Stop)/ })
    .last();
const composer = (page) => page.locator('[data-slot="composer"] textarea').first();

export default function racer({ lang, layout, phone = layout === "phone", now }) {
  const T = COPY[lang];
  const game = (rev) => app("racer", "Night racer", "夜间赛车", rev);
  const marks = MARKS.map((ms) => ms - (phone ? PHONE_START : 0));
  return {
    route: `/chat/${SESSION}`,
    length: marks.at(-1),
    // `--layout phone --size 350x820`: the conversation and the game, without the bars above them.
    ...(phone ? { clip: { x: 0, y: 114, width: 350, height: 706 } } : {}),
    keys: marks,
    scene: scene({
      copy: T,
      id: SESSION,
      folder: "racer",
      now,
      running: false,
      apps: phone ? [game("v1")] : [],
      history: phone ? [user(T.asks[0]), assistant(T.replies[0])] : [],
    }),
    async before(stage) {
      const { page } = stage;
      if (phone) {
        await openApp(stage, "racer");
        await stage.click(composer);
      } else {
        // The window is the game's: the sidebar folded, the App Center open, the dock at its largest.
        await stage.click((p) =>
          p.getByRole("button", { name: /收起侧栏|Collapse sidebar/ }).first(),
        );
        for (let i = 0; i < 4 && !(await launcherApps(page).isVisible()); i += 1) {
          await stage.click(launcher);
          await page.waitForTimeout(600);
        }
        await stage.click(launcherApps);
      }
      // A panel still opening takes no drag: pull until it gives no more.
      const edge = () => page.getByTestId("dock-resizer").boundingBox();
      for (let i = 0; i < 5; i += 1) {
        const from = await edge();
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(200, phone ? 200 : 300, { steps: 4 });
        await page.mouse.up();
        await page.waitForTimeout(700);
        const to = await edge();
        if (i > 0 && Math.hypot(to.x - from.x, to.y - from.y) < 1) break;
      }
    },
    play(stage) {
      const say = (ms, ...records) => stage.say(ms, SESSION, [[0, records]]);
      // The hand rests by the send button while the film stands; a finger needs no such hint.
      const rest = (ms) => {
        if (!phone) stage.point(ms, sendButton, { travel: 200, click: false, at: [0.4, -0.7] });
      };
      const send = (ms) => {
        if (phone) stage.press(ms, "Enter");
        else stage.point(ms - 160, sendButton, { travel: 100 });
        rest(ms + 120);
        stage.send(ms + 60, "status", SESSION, "running");
      };
      // Where the game goes, for the page that lays it there.
      stage.at(marks[0], async () => {
        const frame = stage.page.locator('iframe[src*="/workbenches/racer/"]');
        console.log("game", JSON.stringify(await frame.boundingBox()));
        console.log("send", JSON.stringify(await sendButton(stage.page).boundingBox()));
      });
      if (phone) {
        stage.type(100, T.asks[1], 560);
      } else {
        stage.hand(330, 520);
        stage.point(120, composer, { travel: 260 });
        stage.type(480, T.asks[0], 900);
        send(1550);
        say(
          1900,
          begin(),
          call("write", "write_file", {
            path: "app/index.html",
            content: "<!doctype html>",
            description: T.write,
          }),
          end(),
        );
        say(3000, output("write", "Wrote app/index.html"));
        stage.send(3050, "app", game("v1"));
        stage.say(3100, SESSION, reply(T.replies[0], 700));
        stage.send(3900, "status", SESSION, "idle");
        stage.point(3500, appTile("racer"), { travel: 520 });
        stage.point(4450, composer, { travel: 420 });
        stage.type(4950, T.asks[1], 420);
        rest(5380);
      }
      T.edits.forEach((edit, i) => {
        const from = marks[i];
        send(from + 100);
        say(
          from + 380,
          begin(),
          call(`edit-${i}`, "edit_file", {
            path: "app/index.html",
            old_string: "",
            new_string: "",
            description: edit,
          }),
          end(),
        );
        say(from + 1080, output(`edit-${i}`, "Edited app/index.html"));
        stage.send(from + 1100, "app", game(`v${i + 2}`));
        stage.say(from + 1150, SESSION, reply(T.replies[i + 1], 800));
        stage.send(from + 2100, "status", SESSION, "idle");
        if (!T.asks[i + 2]) return;
        stage.type(from + 2300, T.asks[i + 2], 560);
      });
    },
  };
}
