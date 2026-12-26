import { Component } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

export {
  createOnboardingRuntimePlugin,
  type OnboardingController,
  type OnboardingRouterLike,
  type OnboardingRuntimePlugin,
  type OnboardingStatus,
} from "./runtime.js";

/**
 * Standard Onboarding plugin manifest: declares the Onboarding Workbench (`workbenches/onboarding`).
 */
@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "onboarding.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "onboarding.card",
        title: "Onboarding",
        titleZh: "首次安装引导",
        descriptionZh:
          "首次启动引导工作台：拉取固定清单中的发行包，并在安装完成后切换到完整 Harness。",
        shortDescription: "First-launch installer workbench.",
        shortDescriptionZh: "首次启动安装引导工作台。",
        category: "utilities",
        preinstall: false,
        icon: "icon.svg",
      },
    ],
    "PluginLibraryModule.workbenches": [
      { id: "onboarding.workbench.onboarding", name: "onboarding", path: "workbenches/onboarding" },
    ],
  },
})
export class OnboardingPlugin {}

export default { modules: [OnboardingPlugin] } satisfies Plugin;
