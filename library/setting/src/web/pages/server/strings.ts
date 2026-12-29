/** The page's own texts, zh and en; what the pages share is `S.settingsPage`. Read as `T` at render time. */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

const zh = {
  /** What the Advanced fold holds. */
  advancedHolds: "附件上限、终端和标签页上限、Git",
  probe: {
    label: "测速",
    hint: "从这台服务端向每家发一个不带密钥的请求，和应用自己的请求走同一条路。",
    /** While an address has been typed and not saved. */
    savedOnly: "测的是已保存的地址；新地址先保存。",
    addresses: "点「测速」时才会请求这些地址，不带密钥：",
    idle: "还没有测过",
    running: "测速中",
    /** The request for this one failed: this server measured nothing. */
    unmeasured: "未测到",
    allReached: (n: number): string => `${n} 家都连得上`,
    someReached: (reached: number, n: number): string => `${n} 家里 ${reached} 家连得上`,
    noneReached: "一家也连不上",
    providers: "模型服务商",
  },
  proxy: {
    title: "代理",
    address: "代理地址",
    addressHint: "形如 http://127.0.0.1:7890；留空则跟随系统代理。",
    passwordKept: "地址里有密码，这里不显示。",
    forApp: "应用自己走代理",
    forAgent: "Agent 的命令走代理",
    note: "应用自己访问本机和内网的地址时，总是直接连接。",
  },
};

const en: typeof zh = {
  advancedHolds: "Attachment sizes, terminal and tab limits, Git",
  probe: {
    label: "Speed test",
    hint: "Sends each provider one request without a key from this server, the way the app itself goes.",
    savedOnly: "Tests the saved address. Save the new one first.",
    addresses: "Only when you press Test are these addresses requested, without a key:",
    idle: "Not tested yet",
    running: "Testing",
    unmeasured: "Not measured",
    allReached: (n) => `All ${n} answered`,
    someReached: (reached, n) => `${reached} of ${n} answered`,
    noneReached: "None answered",
    providers: "Model providers",
  },
  proxy: {
    title: "Proxy",
    address: "Proxy address",
    addressHint: "Like http://127.0.0.1:7890. Blank follows the system proxy.",
    passwordKept: "The address holds a password, which isn’t shown here.",
    forApp: "The app itself uses the proxy",
    forAgent: "The Agents’ commands use the proxy",
    note: "The app itself always reaches this computer and the local network directly.",
  },
};

/** Both languages, for the search (settings-search-rows.ts). */
export const TEXTS = { zh, en };

export const T = defineStrings(TEXTS);
