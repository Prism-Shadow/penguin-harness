/**
 * The new-user guide as a plugin (the server half, `.`): the module that tells which of the six
 * first steps an account has done (`GettingStartedModule`, src/server/), and what the plugin
 * library lists for it. The panel itself is the web half (`./web`), compiled into the Web App.
 *
 * The card says `preinstall: true` (PRFC-0030): every Project lists the module, so the guide is
 * there on a first start. Turned off, a new account meets the first-run model prompt as before.
 */
import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { GettingStartedModule } from "./server/module.js";

@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "getting-started.docs", path: "docs" }],
    "DocsModule.entries": [{ id: "getting-started.server.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "getting-started.card",
        title: "New-user guide",
        titleZh: "新手引导",
        descriptionZh:
          "页面右下角的一张小面板，带新账号走完最初的六步：从设置模型到连接远程消息应用。每一步是否完成，只看服务端查得到的事实。可以跳过、折叠或关闭，也可以在设置里重新打开。",
        shortDescription: "Six first steps for a new account, ticked when they are really done.",
        shortDescriptionZh: "带新账号走完最初的六步，做到了才算完成。",
        category: "office-productivity",
        icon: "icon.svg",
        preinstall: true,
      },
    ],
  },
})
export class GettingStartedPlugin {}

export default { modules: [GettingStartedPlugin, GettingStartedModule] } satisfies Plugin;
