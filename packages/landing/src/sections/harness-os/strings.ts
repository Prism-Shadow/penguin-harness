/** The copy of the Harness OS section, in both languages. */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";

const zh = {
  title: "Harness\u00a0OS：Vibe\u00a0Coding，所见即所得",
  lead: "应用生成后立即可用，支持持续修改与热更新。",
  demo: "演示",
  replay: "重新播放",
  /** The film of the app, in words. */
  film: "PenguinHarness 的对话界面：用户用一句话生成夜间赛车游戏，再用三句话加入大雨、对手赛车和氮气加速，游戏在右侧持续运行。",
  /** The four sentences, as the film writes them. */
  asks: [
    "做一个夜间城市赛车游戏",
    "下一场大雨，路面要有倒影",
    "加一辆对手赛车，和我抢第一",
    "再加一个氮气加速",
  ],
  send: (ask: string) => `发送：${ask}`,
  updated: (version: number) => `已热更新到 v${version}`,
  game: "夜间赛车",
  take: "接管驾驶",
  keys: "← → 转向，Esc 交还",
  keysTurbo: "← → 转向，空格加速，Esc 交还",
  swipe: "左右滑动转向",
  turbo: "氮气加速",
};

export type HarnessOsCopy = typeof zh;

const en: HarnessOsCopy = {
  title: "Harness\u00a0OS: vibe\u00a0coding, what you see is what you get",
  lead: "Generated apps run at once and take further changes by hot reload.",
  demo: "Demo",
  replay: "Replay",
  film: "A conversation in PenguinHarness: one sentence generates a night racing game, three more add rain, a rival car and a turbo, while the game keeps running on the right.",
  asks: [
    "Make a racing game through a city at night",
    "Let it pour, with reflections on the road",
    "Add a rival car that fights me for first place",
    "Now add a turbo boost",
  ],
  send: (ask) => `Send: ${ask}`,
  updated: (version) => `Hot-reloaded to v${version}`,
  game: "Night racer",
  take: "Take the wheel",
  keys: "← → steer, Esc hands back",
  keysTurbo: "← → steer, Space turbo, Esc hands back",
  swipe: "Swipe sideways to steer",
  turbo: "Turbo",
};

export function useHarnessOsCopy(): HarnessOsCopy {
  return useSiteLocale().locale === "zh" ? zh : en;
}
