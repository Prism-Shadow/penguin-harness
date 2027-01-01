/** The words round the button, and the prompt it copies. */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";

const zh = {
  button: "一键复刻",
  idle: "让你的 Agent 做出同款应用，放进应用中心",
  copied: "已复制，粘贴到 PenguinHarness 对话中发送。",
  install: "还没有安装？",
  refused: "浏览器未允许复制，请手动复制下面的提示词。",
  prompt: (
    name: string,
    readme: string,
  ) => `在我的 PenguinHarness 里完整复刻「${name}」这个应用，并放到应用中心。

先完整读完这份说明，再按它动手：
${readme}

说明旁边有应用的源码：先下载、读过，再据此做成一个带工作台的插件，安装到当前 Agent。沿用我现在的审批模式，不要修改任何设置。

完成后告诉我：在应用中心怎么打开，实际检查了什么，接下来还可以让你改什么。`,
};

const en: typeof zh = {
  button: "Recreate this app",
  idle: "Your own Agent builds it into your App Center",
  copied: "Copied. Paste it into a PenguinHarness chat.",
  install: "Not installed yet?",
  refused: "The browser did not allow copying. Copy the prompt below by hand.",
  prompt: (
    name,
    readme,
  ) => `Recreate the whole "${name}" app in my PenguinHarness and put it in the App Center.

First read this page to the end, then follow it:
${readme}

The app's source files lie beside that page. Download and read them, then build the app from them as a plugin with a workbench, installed on the current Agent. Keep to my current approval mode and change no settings.

When you are done, tell me how to open it from the App Center, what you actually checked, and what I can ask you to change next.`,
};

export type RecreateCopy = typeof zh;
export function useRecreateCopy(): RecreateCopy {
  return useSiteLocale().locale === "zh" ? zh : en;
}
