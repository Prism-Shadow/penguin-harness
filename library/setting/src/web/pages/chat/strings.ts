/** The page's own texts, zh and en; what the pages share is `S.settingsPage`. Read as `T` at render time. */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

export const zh = {
  process: "过程显示多少",
  processNote: {
    compact: "只有当前这一步",
    standard: "列出每一步",
    expanded: "思考和结果都打开",
  },
  send: "发送",
  newline: "换行",
  sendBy: (key: string) => `${key} 发送`,
  notifications: "通知",
  tryNotice: "试一下",
  systemSettings: "打开系统设置",
  /** The one line under the notification's name: what happens, or why nothing can. */
  notice: {
    on: "窗口在后台时弹出。这台设备已允许通知。",
    off: "关着：任务完成时只在侧栏标出来。这台设备已允许通知。",
    offNotAsked: "关着：任务完成时只在侧栏标出来。这台设备还没有询问过权限。",
    sent: "发出去了。没看到就查一下系统的通知设置和勿扰模式。",
    failed: "系统没有显示它。请查一下系统的通知设置和勿扰模式。",
    denied: "系统拒绝了通知。请先在系统的通知设置里允许。",
    dismissed: "权限提示没有得到答复，再点一次会重新询问。",
    notAllowedHere: "这台设备还没有允许。打开开关，再选「允许」。",
    unsupported: "这个浏览器不支持系统通知。",
  },
  preview: {
    title: "预览",
    /** What the picture shows, for a reader who does not see it. */
    describe: (look: { process: string; send: string; ball: boolean }): string =>
      `对话预览：过程「${look.process}」，${look.send} 发送，${look.ball ? "显示" : "不显示"}悬浮球`,
    chat: "安装说明",
    before: { message: "写一份安装说明", reply: "写好了，在 `README.md` 里。" },
    message: "安装步骤改用 Homebrew",
    reply: "先对照 [Homebrew 的说明](https://docs.brew.sh/)，再改安装步骤。",
    thinking: "先看安装步骤写在哪里，再确认 Homebrew 里有没有这个包。",
    draft: "卸载的办法也写上",
    info: "penguin: stable 0.3.0",
  },
};

export const en: typeof zh = {
  process: "How much of the work shows",
  processNote: {
    compact: "Only the current step",
    standard: "Every step in a list",
    expanded: "Thinking and results open",
  },
  send: "Send",
  newline: "New line",
  sendBy: (key) => `${key} sends`,
  notifications: "Notifications",
  tryNotice: "Try it",
  systemSettings: "Open system settings",
  notice: {
    on: "Shows while the window is in the background. This device allows it.",
    off: "Off: a finished task is only marked in the sidebar. This device allows notifications.",
    offNotAsked:
      "Off: a finished task is only marked in the sidebar. This device hasn't been asked yet.",
    sent: "Sent. Not there? Check your system's notification settings.",
    failed: "Your system didn't show it. Check its notification settings.",
    denied: "Your system blocks them. Allow them in its notification settings.",
    dismissed: "The permission prompt got no answer. Try again to see it again.",
    notAllowedHere: "Not allowed on this device yet. Turn it on, then select Allow.",
    unsupported: "This browser can't show system notifications.",
  },
  preview: {
    title: "Preview",
    describe: (look) =>
      `Chat preview: work shown as “${look.process}”, ${look.send} sends, floating button ${look.ball ? "shown" : "hidden"}`,
    chat: "Install guide",
    before: { message: "Write an install guide", reply: "Done. It's in `README.md`." },
    message: "Use Homebrew in the install steps",
    reply: "I'll check the [Homebrew docs](https://docs.brew.sh/) first, then change the steps.",
    thinking: "First find where the install steps are, then see if Homebrew has the package.",
    draft: "Add how to uninstall it, too",
    info: "penguin: stable 0.3.0",
  },
};

export const T = defineStrings({ zh, en });
