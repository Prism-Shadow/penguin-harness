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
  recreate: {
    button: "一键复刻",
    idle: "让你的 Agent 做出同款应用，放进应用中心",
    copied: "已复制，粘贴到 PenguinHarness 对话中发送。",
    install: "还没有安装？",
    refused: "浏览器未允许复制，请手动复制下面的提示词。",
    prompt: (
      readme: string,
    ) => `在我的 PenguinHarness 里完整复刻「夜间赛车」这个应用，并放到应用中心。

先完整读完这份说明，再按它动手：
${readme}

说明旁边有应用的源码：先下载、读过，再据此做成一个带工作台的插件，安装到当前 Agent。沿用我现在的审批模式，不要修改任何设置。

完成后告诉我：在应用中心怎么打开，实际检查了什么，接下来还可以让你改什么。`,
  },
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
  recreate: {
    button: "Recreate this app",
    idle: "Your own Agent builds it into your App Center",
    copied: "Copied. Paste it into a PenguinHarness chat.",
    install: "Not installed yet?",
    refused: "The browser did not allow copying. Copy the prompt below by hand.",
    prompt: (
      readme,
    ) => `Recreate the whole "Night racer" app in my PenguinHarness and put it in the App Center.

First read this page to the end, then follow it:
${readme}

The app's source files lie beside that page. Download and read them, then build the app from them as a plugin with a workbench, installed on the current Agent. Keep to my current approval mode and change no settings.

When you are done, tell me how to open it from the App Center, what you actually checked, and what I can ask you to change next.`,
  },
};

export function useHarnessOsCopy(): HarnessOsCopy {
  return useSiteLocale().locale === "zh" ? zh : en;
}
