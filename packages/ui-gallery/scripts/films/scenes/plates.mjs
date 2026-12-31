/** Case: a small plate reading model that runs on a CPU, retrained on what it misread. */
import { assistant, output, reply, user } from "../records.mjs";
import { app } from "../stage.mjs";
import { exec, inApp, openApp, scene } from "./common.mjs";

const SESSION = "film-plates";
const COPY = {
  zh: {
    user: "我",
    project: "停车场项目",
    title: "车牌识别模型",
    others: ["样本标注检查", "道闸接口", "夜间样本"],
    ask: "用我们的车牌样本训练一个轻量识别模型，支持 CPU 推理，并根据误读样本持续改进。",
    built: "v1 已训练完成，可在 CPU 上推理。正在用验证样本评测。",
    evaluate: "评测 v1",
    finding: "评测发现误读：B 识别为 8。误读样本已加入训练集，正在重新训练。",
    train: "重新训练：v2",
    done: "v2 已完成训练并通过复测，原误读样本识别正确。",
  },
  en: {
    user: "Me",
    project: "Parking",
    title: "Plate model",
    others: ["Label check", "Gate API", "Night samples"],
    ask: "Train a compact plate reading model on our samples. It has to run on CPU and keep improving from what it misreads.",
    built: "v1 is trained and runs on CPU. Evaluating it on the validation samples.",
    evaluate: "Evaluate v1",
    finding:
      "The evaluation found a misread: B came out as 8. Adding those samples to the training set and retraining.",
    train: "Retrain as v2",
    done: "v2 is trained and passed re-evaluation. It now reads the misread sample correctly.",
  },
};

export default function plates({ lang, now }) {
  const T = COPY[lang];
  const model = (rev) => app("plates", "Plate reader", "车牌识别", rev, `&lang=${lang}`);
  const say = (stage, ms, ...records) => stage.say(ms, SESSION, [[0, records]]);
  return {
    route: `/chat/${SESSION}`,
    length: 10_000,
    scene: scene({
      copy: T,
      id: SESSION,
      folder: "plates",
      now,
      apps: [model("v1")],
      history: [
        user(T.ask),
        assistant(T.built),
        ...exec("evaluate", T.evaluate, "python evaluate.py --device cpu --model v1"),
      ],
    }),
    before: (stage) => openApp(stage, "plates"),
    play(stage) {
      stage.hand(560, 420);
      stage.point(300, inApp("plates", "button"), { travel: 560 });
      say(stage, 2500, output("evaluate", "misread: B -> 8"));
      stage.say(2650, SESSION, reply(T.finding, 1100));
      say(stage, 3900, ...exec("train", T.train, "python train.py --device cpu --add misreads/"));
      say(stage, 5500, output("train", "saved models/v2"));
      stage.send(5600, "app", model("v2"));
      stage.say(5700, SESSION, reply(T.done, 900));
      stage.point(6200, inApp("plates", "button"), { travel: 480 });
      stage.send(6900, "status", SESSION, "idle");
    },
  };
}
