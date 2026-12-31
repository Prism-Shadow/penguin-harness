/** Case: a plate reading model is evaluated, retrained on its misread, exported and served. */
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
    ask: "优化我们的车牌识别模型，用标注样本评测，达标后导出为 CPU 版本并部署成服务。",
    built: "正在用标注样本评测 v1。",
    evaluate: "评测 v1",
    finding: "v1 有一个样本误读：B 识别为 8。正在补充同类样本并重新训练。",
    train: "训练 v2",
    better: "v2 在这些样本上全部识别正确。接下来导出并部署。",
    export: "导出 ONNX 模型（CPU）",
    serve: "启动识别服务",
    done: "识别服务已在 CPU 上运行：`POST /v1/plates`",
  },
  en: {
    user: "Me",
    project: "Parking",
    title: "Plate model",
    others: ["Label check", "Gate API", "Night samples"],
    ask: "Improve our plate reading model. Evaluate it on labeled samples, then export it for CPU and deploy it as a service.",
    built: "Evaluating v1 on the labeled samples.",
    evaluate: "Evaluate v1",
    finding: "v1 misreads one sample: B came out as 8. Adding similar samples and retraining.",
    train: "Train v2",
    better: "v2 reads all of these samples correctly. Exporting and deploying it next.",
    export: "Export to ONNX for CPU",
    serve: "Start the service",
    done: "The plate service is running on CPU: `POST /v1/plates`",
  },
};

export default function plates({ lang, now }) {
  const T = COPY[lang];
  const model = (rev) => app("plates", "Plate reader", "车牌识别", rev, `&lang=${lang}`);
  const say = (stage, ms, ...records) => stage.say(ms, SESSION, [[0, records]]);
  return {
    route: `/chat/${SESSION}`,
    length: 12_000,
    scene: scene({
      copy: T,
      id: SESSION,
      folder: "plates",
      now,
      apps: [model("v0")],
      history: [
        user(T.ask),
        assistant(T.built),
        ...exec("evaluate", T.evaluate, "python evaluate.py --model v1"),
      ],
    }),
    before: (stage) => openApp(stage, "plates"),
    play(stage) {
      stage.hand(560, 470);
      // The samples, one by one.
      stage.send(250, "app", model("v1"));
      say(stage, 1700, output("evaluate", "misread: B -> 8"));
      stage.say(1800, SESSION, reply(T.finding, 900));
      say(stage, 2850, ...exec("train", T.train, "python train.py --add misreads/"));
      say(stage, 4200, output("train", "saved models/v2"));
      stage.send(4300, "app", model("v2"));
      stage.say(5500, SESSION, reply(T.better, 700));
      // The model leaves the workshop.
      say(stage, 6350, ...exec("export", T.export, "python export.py models/v2 --format onnx"));
      say(stage, 7450, output("export", "saved plates-v2.onnx"));
      say(stage, 7500, ...exec("serve", T.serve, "python serve.py plates-v2.onnx --device cpu"));
      say(stage, 8350, output("serve", "listening"));
      stage.say(8450, SESSION, reply(T.done, 500));
      stage.send(9000, "status", SESSION, "idle");
      // The service answers.
      stage.point(8900, inApp("plates", '[data-view="service"]'), { travel: 480 });
      stage.point(9700, inApp("plates", ".result button"), { travel: 420 });
    },
  };
}
