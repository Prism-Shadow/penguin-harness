/** The words of the plate reader, in both languages. */
const zh = {
  kinds: { day: "白天", night: "夜间", rain: "雨天", dirt: "脏污" },
  wall: "测试画面",
  picture: (kind: string, text: string) => `${kind}的停车场画面，车牌为 ${text}`,
  own: "车牌号",
  ownHint: "7 位字母或数字",
  next: "换一辆车",
  version: "模型版本",
  versions: ["只用白天画面训练", "加入夜间、雨天、脏污"],
  trained: (n: number) => `训练画面 ${n / 10000} 万张`,
  right: "识别正确",
  wrong: (n: number) => `错 ${n} 位`,
  reading: "识别中",
  broken: "模型未能加载",
  took: (ms: number) => `本机用时 ${ms} 毫秒`,
  accuracy: "整牌识别率",
  tested: (n: number) => `${n.toLocaleString("en")} 张未训练过的画面`,
  curve: "训练过程",
  pictures: (n: number) => (n ? `${n / 10000} 万张` : "0"),
  weights: "模型体积",
  size: (from: number, to: number) => [`FP32 ${from} KB`, `INT8 ${to} KB`],
};

export type Words = typeof zh;

const en: Words = {
  kinds: { day: "Day", night: "Night", rain: "Rain", dirt: "Dirt" },
  wall: "Test pictures",
  picture: (kind, text) => `Car park camera, ${kind.toLowerCase()}, plate ${text}`,
  own: "Plate",
  ownHint: "7 letters or digits",
  next: "Next car",
  version: "Model version",
  versions: ["Trained by day only", "Adds night, rain and dirt"],
  trained: (n) => `${n.toLocaleString("en")} training pictures`,
  right: "All correct",
  wrong: (n) => `${n} wrong`,
  reading: "Reading",
  broken: "The model did not load",
  took: (ms) => `${ms} ms on this device`,
  accuracy: "Plates read in full",
  tested: (n) => `${n.toLocaleString("en")} pictures it never saw`,
  curve: "Training",
  pictures: (n) => (n ? `${n / 1000}k pictures` : "0"),
  weights: "Model size",
  size: (from, to) => [`FP32 ${from} KB`, `INT8 ${to} KB`],
};

export const words = (lang: "zh" | "en"): Words => (lang === "zh" ? zh : en);
