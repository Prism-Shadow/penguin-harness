/**
 * What the search finds on this page beyond the rows of settings-search.ts. A row with the id of
 * one there takes its place (another name, more words, another anchor). The names these rows had
 * before are among their words.
 */
import type { SearchRow } from "../../settings-search";
import { TEXTS } from "./strings";

const named = (pick: (t: typeof TEXTS.zh) => string) => ({
  zh: pick(TEXTS.zh),
  en: pick(TEXTS.en),
});
const PROXY = ["代理", "proxy", "proxies", "谁走代理", "直连", "direct"];

export const ROWS: readonly SearchRow[] = [
  {
    id: "proxy-app",
    category: "server",
    label: named((t) => t.proxy.forApp),
    also: [...PROXY, "应用程序使用代理", "Application uses the proxy"],
    when: (c) => c.viewer.isAdmin,
  },
  {
    id: "proxy-agent",
    category: "server",
    label: named((t) => t.proxy.forAgent),
    also: [...PROXY, "Agent 环境使用代理", "Agent environment uses the proxy", "HTTP_PROXY"],
    when: (c) => c.viewer.isAdmin,
  },
  {
    id: "proxy-probe",
    category: "server",
    label: named((t) => t.probe.label),
    also: [
      "连通性测速",
      "测速",
      "连通",
      "延迟",
      "Reachability test",
      "latency",
      "ping",
      "OpenAI",
      "Anthropic",
      "Gemini",
      "DeepSeek",
    ],
    when: (c) => c.viewer.isAdmin,
  },
];
