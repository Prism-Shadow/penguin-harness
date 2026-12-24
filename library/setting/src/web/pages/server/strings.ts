/** The page's own texts, zh and en; what the pages share is `S.settingsPage`. Read as `T` at render time. */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

const zh = {
  /** What the Advanced fold holds. */
  advancedHolds: "附件上限、终端和标签页上限、Git",
  /** The picture: who goes out, by which way, to where. */
  route: {
    title: "谁走代理",
    app: "应用自己",
    appDoes: "调用模型、下载插件",
    agents: "Agent 的命令",
    agentsDo: "curl、git、npm…",
    proxied: "走代理",
    /** On a narrow page, which has no box for the proxy. */
    proxiedAt: (place: string): string => `走代理 ${place}`,
    proxiedBySystem: "走系统代理，没有设置时直接连接",
    direct: "直接连接",
    proxy: "代理",
    systemProxy: "系统代理",
    /** Under the system proxy: the server doesn't know whether there is one. */
    systemNone: "没有设置时直接连接",
    unused: "没有人走这里",
    providers: "模型提供方",
    sites: "命令访问的网站",
    note: "本机和内网的地址总是直接连接。",
  },
  probe: {
    label: "测速",
    hint: "从这台服务端向每家发一个不带密钥的请求，走「应用自己」这条线。",
    /** While an address has been typed and not saved. */
    savedOnly: "测的是已保存的地址；新地址先保存。",
    addresses: "点「测速」时才会请求这些地址，不带密钥：",
    idle: "还没有测过",
    running: "测速中",
    allReached: (n: number): string => `${n} 家都连得上`,
    someReached: (reached: number, n: number): string => `${n} 家里 ${reached} 家连得上`,
    noneReached: "一家也连不上",
  },
  proxy: {
    title: "代理",
    address: "代理地址",
    addressHint: "形如 http://127.0.0.1:7890；留空则跟随系统代理。",
    passwordKept: "地址里有密码，这里不显示。",
    forApp: "应用自己走代理",
    forAgent: "Agent 的命令走代理",
  },
};

const en: typeof zh = {
  advancedHolds: "Attachment sizes, terminal and tab limits, Git",
  route: {
    title: "Who uses the proxy",
    app: "The app itself",
    appDoes: "Calls models, downloads plugins",
    agents: "The Agents’ commands",
    agentsDo: "curl, git, npm…",
    proxied: "Through the proxy",
    proxiedAt: (place) => `Through the proxy ${place}`,
    proxiedBySystem: "Through the system proxy; direct when none is set",
    direct: "Direct",
    proxy: "Proxy",
    systemProxy: "System proxy",
    systemNone: "Direct when none is set",
    unused: "Nobody goes through it",
    providers: "Model providers",
    sites: "Sites the commands visit",
    note: "Addresses on this computer and the local network are always reached directly.",
  },
  probe: {
    label: "Speed test",
    hint: "Sends each provider one request without a key from this server, the way the app itself goes.",
    savedOnly: "Tests the saved address. Save the new one first.",
    addresses: "Only when you press Test are these addresses requested, without a key:",
    idle: "Not tested yet",
    running: "Testing",
    allReached: (n) => `All ${n} answered`,
    someReached: (reached, n) => `${reached} of ${n} answered`,
    noneReached: "None answered",
  },
  proxy: {
    title: "Proxy",
    address: "Proxy address",
    addressHint: "Like http://127.0.0.1:7890. Blank follows the system proxy.",
    passwordKept: "The address holds a password, which isn’t shown here.",
    forApp: "The app itself uses the proxy",
    forAgent: "The Agents’ commands use the proxy",
  },
};

/** Both languages, for the search (search.ts). */
export const TEXTS = { zh, en };

export const T = defineStrings(TEXTS);
