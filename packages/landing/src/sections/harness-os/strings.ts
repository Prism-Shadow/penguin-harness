/**
 * The copy of the Harness OS section, in both languages. What is in the app is in English on both
 * pages: the sentences of its film and the words on the game.
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { RaceCopy } from "./race";

/** The four sentences, as the film writes them. */
export const SENTENCES = [
  "Make a racing game through a city at night",
  "Let it pour, with reflections on the road",
  "Add a rival car that fights me for first place",
  "Now add a turbo boost",
] as const;

export const GAME: RaceCopy = {
  game: "Night racer",
  take: "Take the wheel",
  keys: "← → steer, Esc hands back",
  keysTurbo: "← → steer, Space turbo, Esc hands back",
  swipe: "Swipe sideways to steer",
  turbo: "Turbo",
};

const zh = {
  title: "Harness\u00a0OS：Vibe\u00a0Coding，所见即所得",
  replay: "重新播放",
  /** The film of the app, in words. */
  film: "PenguinHarness 录屏（演示数据）：用户用一句话生成夜间赛车游戏，再用三句话加入大雨、对手赛车和氮气加速，游戏在右侧持续运行。",
  send: (sentence: string) => `发送：${sentence}`,
  updated: (version: number) => `已热更新到 v${version}`,
};

export type HarnessOsCopy = typeof zh;

const en: HarnessOsCopy = {
  title: "Harness\u00a0OS: vibe\u00a0coding, what you see is what you get",
  replay: "Replay",
  film: "A film of PenguinHarness with staged data: one sentence generates a night racing game, three more add rain, a rival car and a turbo, while the game keeps running on the right.",
  send: (sentence) => `Send: ${sentence}`,
  updated: (version) => `Hot-reloaded to v${version}`,
};

export function useHarnessOsCopy(): HarnessOsCopy {
  return useSiteLocale().locale === "zh" ? zh : en;
}
