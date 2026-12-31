/** Case: a raffle app for the company party, and a video made to congratulate the winners. */
import { assistant, output, reply, user } from "../records.mjs";
import { app } from "../stage.mjs";
import { exec, inApp, openApp, scene } from "./common.mjs";

const SESSION = "film-raffle";
const VIDEO = { zh: "祝贺视频.mp4", en: "congratulations.mp4" };
const COPY = {
  zh: {
    user: "我",
    project: "行政团队",
    title: "年会抽奖",
    others: ["年会流程", "场地对比", "节目单"],
    ask: "做一个公司年会抽奖小程序，奖品分三档。",
    built: "抽奖小程序已上线，可以在应用中心打开。",
    next: "再为中奖同事生成一段祝贺视频。",
    making: "生成祝贺视频",
    done: `祝贺视频已生成，可在抽奖结束后播放：\`${VIDEO.zh}\``,
  },
  en: {
    user: "Me",
    project: "Office team",
    title: "Party raffle",
    others: ["Party plan", "Venues", "Program"],
    ask: "Build a raffle app for our holiday party, with three prize tiers.",
    built: "The raffle app is live. You can open it from the App Center.",
    next: "Now make a short video to congratulate the winners.",
    making: "Generate the video",
    done: `The video is ready to play after the draw: \`${VIDEO.en}\``,
  },
};

export default function raffle({ lang, now }) {
  const T = COPY[lang];
  const file = VIDEO[lang];
  return {
    route: `/chat/${SESSION}`,
    length: 10_000,
    clips: { [file]: { page: "raffle/video.html", hash: lang, seconds: 5 } },
    scene: scene({
      copy: T,
      id: SESSION,
      folder: "party",
      now,
      apps: [app("raffle", "Holiday raffle", "年会抽奖", "v1", `&lang=${lang}`)],
      media: { [file]: "raffle/video.mp4" },
      history: [
        user(T.ask),
        assistant(T.built),
        user(T.next),
        ...exec("video", T.making, `node scripts/make-video.mjs --out ${file}`),
      ],
    }),
    before: (stage) => openApp(stage, "raffle"),
    play(stage) {
      stage.hand(520, 470);
      stage.point(350, inApp("raffle", "button"), { travel: 620 });
      stage.say(3600, SESSION, [[0, [output("video", `Saved ${file}`)]]]);
      stage.say(3750, SESSION, reply(T.done, 900));
      stage.send(4750, "status", SESSION, "idle");
      stage.point(5000, (page) => page.getByText(file, { exact: true }).last(), { travel: 620 });
      stage.watch(6100, (page) => page.locator("video").first());
    },
  };
}
