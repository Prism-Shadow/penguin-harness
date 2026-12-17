/**
 * Plugin download mirrors. The settings group applies its ordered list at boot and
 * after every save. Each selected mirror is a source of metadata as well as bytes.
 * Assets remain subject to the integrity pins in their corresponding documents.
 */
import { NIGHTLY_INDEX_URL } from "@prismshadow/penguin-core/plugin-index";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { PluginConfig } from "./config.js";
import type { PluginProxyRule } from "./registry.js";

/** The group's name (its contribution id), and what the stored document is keyed by. */
export const PLUGIN_MIRRORS_GROUP = "plugin-mirrors";

/** Published by the same project on every push, independently of the nightly release. */
export const PAGES_INDEX_URL = "https://prism-shadow.github.io/penguin-harness-plugins/index.json";

/**
 * The rules the built-in mirrors run as, in try order: each mirror's rules follow the
 * mirror's own order, and a mirror a user turns off contributes nothing. The rules ride
 * the same gates as any configured rule (`rewriteRuleRisk` at apply), so a pattern that
 * could pin a match never reaches a fetch.
 */
export const MIRROR_RULES: readonly (readonly PluginProxyRule[])[] = [
  // Registry documents and npm tarballs.
  [
    {
      kind: "rewrite",
      match: "^https:\\/\\/registry\\.npmjs\\.org\\/(.+)$",
      rewrite: "https://registry.npmmirror.com/$1",
    },
  ],
  // Public repository files, including the market document and its pictures.
  [
    {
      kind: "rewrite",
      match: "^https:\\/\\/raw\\.githubusercontent\\.com\\/([^/]+)\\/([^/]+)\\/(.*)$",
      rewrite: "https://fastly.jsdelivr.net/gh/$1/$2@$3",
    },
    {
      kind: "rewrite",
      match: "^https://github\\.com/([^/]+)/([^/]+)/raw/refs/heads/([^/]+)/(.+)$",
      rewrite: "https://fastly.jsdelivr.net/gh/$1/$2@$3/$4",
    },
  ],
  // GitHub release downloads, including the published plugin index.
  [
    {
      kind: "rewrite",
      match: `^${NIGHTLY_INDEX_URL.replaceAll(".", "\\.")}$`,
      rewrite: PAGES_INDEX_URL,
    },
    {
      kind: "rewrite",
      match: "^https:\\/\\/github\\.com\\/(.+)$",
      rewrite: "https://gh-proxy.com/https://github.com/$1",
    },
  ],
];

/** The mirror ids the group's enum names, in try order; the ids MIRROR_RULES is keyed by. */
export type MirrorId = "npm-registry" | "github-raw" | "github-proxy";

/** The same ids, as a value: what mirrorRulesOf filters against and indexes MIRROR_RULES by. */
export const MIRROR_IDS: readonly MirrorId[] = ["npm-registry", "github-raw", "github-proxy"];

/** The rule table the two fetches read, as the last apply left it. */
let activeRules: readonly PluginProxyRule[] = [];

/** The installed mirror policy. An empty list disables all mirror requests. */
export function indexMirrorRules(): readonly PluginProxyRule[] {
  return activeRules;
}

/** The settings group applies (or clears) the rule table the fetches read. */
export function setIndexMirrors(rules: readonly PluginProxyRule[]): void {
  activeRules = rules;
}

/**
 * What a stored choice runs as: the chosen mirrors' rules, in the order the choice names
 * them (a list of ids). An unknown id, a non-array or a non-string entry contributes
 * nothing — the group's own declaration is what the page draws, so a value outside it is
 * a stale document, not a configuration to honor.
 */
export function mirrorRulesOf(value: unknown): readonly PluginProxyRule[] {
  if (!Array.isArray(value)) return [];
  const chosen = value.filter((id): id is MirrorId => MIRROR_IDS.includes(id as MirrorId));
  const rules = chosen.flatMap((id) => MIRROR_RULES[MIRROR_IDS.indexOf(id)] ?? []);
  return rules;
}

@Component({
  contributes: {
    "PluginConfigProvider.groups": [
      {
        // Written out, not named from a constant: a contribution is data the host reads
        // without running the package.
        id: "plugin-mirrors",
        // Drawn inside the Plugin Sources card (source-settings.ts), after the plugin-index
        // field: one card on screen, saved under its own key (`plugin-config:plugin-mirrors`).
        parent: "plugin-sources",
        order: 2,
        properties: {
          mirrors: {
            type: "list",
            title: "Plugin mirrors",
            titleZh: "插件镜像",
            description:
              "If a source is slow or unreachable, try these mirrors in order. For the official index, try the project’s GitHub Pages copy before gh-proxy.com. Use only trusted mirrors, as they can supply package metadata. Clear the list to use the original sources only.",
            descriptionZh:
              "原地址响应慢或连接失败时，按顺序尝试这些镜像。下载官方索引时，先试项目的 GitHub Pages 副本，再试 gh-proxy.com。镜像可提供包信息，请只保留信任的镜像。清空列表后只使用原地址。",
            default: ["npm-registry", "github-raw", "github-proxy"],
            // The page draws one picker per entry from these choices (items.options); the
            // server still holds a list of ids and `mirrorRulesOf` filters what it reads.
            items: {
              options: [
                {
                  value: "npm-registry",
                  title: "npm registry mirror (npmmirror)",
                  titleZh: "npm registry 镜像（npmmirror）",
                },
                {
                  value: "github-raw",
                  title: "GitHub raw via jsDelivr (fastly)",
                  titleZh: "GitHub raw 经 jsDelivr（fastly）",
                },
                {
                  value: "github-proxy",
                  title: "GitHub downloads (gh-proxy.com)",
                  titleZh: "GitHub 下载（gh-proxy.com）",
                },
              ],
            },
            // The ids the group knows; the page draws them as the choices a line can be.
            maxItems: 3,
          },
        },
      },
    ],
  },
  key: "@prismshadow/penguin-server#PluginMirrorSettings",
})
export class PluginMirrorSettings {
  @Use() private readonly pluginConfig!: PluginConfig;

  setup(): void {
    const { pluginConfig } = this;
    const apply = (values: Record<string, unknown>): void => {
      setIndexMirrors(mirrorRulesOf(values.mirrors));
    };
    apply(pluginConfig.get(PLUGIN_MIRRORS_GROUP));
    pluginConfig.watch(PLUGIN_MIRRORS_GROUP, apply);
  }
}
