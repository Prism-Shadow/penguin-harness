/**
 * Where the plugins install from, as a settings group: the npm registry `npm install` runs
 * against is declared on `PluginConfigProvider.groups` like any module's settings, drawn on
 * the Settings dialog's Plugins page and stored under `plugin-config:plugin-sources`, so a
 * restart keeps it. The published index's CDN mirrors have their own group
 * (plugin/mirror-settings.ts); this group is what a user — not a deployer — reaches.
 *
 * `PluginSourceSettings` declares the group and applies what is stored to the installer —
 * on boot and after every save (the watch, so an edit lands without a restart). The default
 * is npm's official registry: unset, nothing is passed to npm and its own configuration
 * stands, exactly as before this group existed.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { PluginConfig } from "./config.js";
import { setNpmRegistry } from "./install.js";

/** The group's name (its contribution id), and what the stored document is keyed by. */
export const PLUGIN_SOURCES_GROUP = "plugin-sources";

/** The registry URL a stored choice names; undefined passes nothing to npm. */
export function npmRegistryOf(value: unknown): string | undefined {
  if (value === "official" || value === undefined || value === null || value === "") {
    return undefined;
  }
  if (typeof value === "string" && /^https:\/\/[^\s/]+/.test(value)) {
    return value;
  }
  return undefined;
}

@Component({
  contributes: {
    "PluginConfigProvider.groups": [
      {
        // Written out, not named from a constant: a contribution is data the host reads
        // without running the package.
        id: "plugin-sources",
        // Leads the Plugins page (order 0): where plugins are listed and installed from comes
        // first; the index's addresses and the mirrors sit inside this card (order 1–2), and
        // the sandbox's card follows.
        order: 0,
        title: "Plugin Sources",
        titleZh: "插件源",
        description:
          "Where plugins are listed and installed from: the npm registry packages install from, the plugin catalogues this deployment reads, and the mirrors tried when those are unreachable.",
        descriptionZh:
          "列出与安装插件的来源：安装包的 npm registry、本部署读取的插件目录，以及这些地址不可达时尝试的镜像。",
        properties: {
          npmRegistry: {
            type: "enum",
            // npm's own registry is what an unset value already means (npmRegistryOf): say so.
            default: "official",
            title: "npm registry",
            titleZh: "npm registry",
            description:
              "The primary registry for plugin packages and dependencies. Leave npm on its default to use the fallback mirrors below, or choose npmmirror as the primary registry.",
            descriptionZh:
              "获取插件及其依赖时首选的 npm registry。默认优先使用官方源，连接失败时可使用下方的备用镜像。也可以直接选择 npmmirror 作为首选源。",
            // Written out, not spread from a constant: a contribution is data the host reads
            // without running the package.
            options: [
              {
                value: "official",
                title: "npm official (registry.npmjs.org)",
                titleZh: "npm 官方（registry.npmjs.org）",
              },
              {
                value: "https://registry.npmmirror.com",
                title: "npmmirror (China)",
                titleZh: "npmmirror（中国镜像）",
              },
            ],
          },
        },
      },
    ],
  },
  key: "@prismshadow/penguin-server#PluginSourceSettings",
})
export class PluginSourceSettings {
  @Use() private readonly pluginConfig!: PluginConfig;

  setup(): void {
    const { pluginConfig } = this;
    const apply = (values: Record<string, unknown>): void => {
      setNpmRegistry(npmRegistryOf(values.npmRegistry));
    };
    apply(pluginConfig.get(PLUGIN_SOURCES_GROUP));
    pluginConfig.watch(PLUGIN_SOURCES_GROUP, apply);
  }
}
