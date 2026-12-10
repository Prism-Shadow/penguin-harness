/**
 * Chinese text around an interpolated name (lib/zh-spacing.ts, used by the plugin and Agent
 * plugin entries of the zh dictionary): a space where a CJK character meets a Latin letter or a
 * digit, never between two CJK characters.
 *
 * - Given a Latin plugin name, the sentence sets it off with a space on each side that meets
 *   Chinese, and none beside punctuation.
 * - Given a Chinese plugin name, the same sentence runs it into the Chinese around it.
 * - Given a version, a count or an Agent name, the same rule holds wherever each lands, and a
 *   name that is empty leaves the sentence as written.
 */
import { describe, expect, it } from "vitest";
import { zh } from "../src/lib/strings";
import { cjk } from "../src/lib/zh-spacing";

describe("Chinese text around an interpolated name", () => {
  it("sets a Latin name off with spaces where it meets Chinese, and none beside punctuation", () => {
    expect(zh.agentPlugins.useLibraryConfirmTitle("LlamaFactory")).toBe(
      "改用插件库里的 LlamaFactory",
    );
    expect(zh.plugins.uninstallConfirmTitle("LlamaFactory")).toBe("卸载 LlamaFactory");
    expect(zh.agentPlugins.useLibraryConfirmVersion("LlamaFactory", "0.2.0")).toBe(
      "将用插件库中的 LlamaFactory 0.2.0 替换这个 Agent 上较新的副本。",
    );
    expect(zh.agentPlugins.useLibraryConfirmChange("LlamaFactory", "0.3.0", "0.2.0")).toBe(
      "将用插件库中的版本替换这个 Agent 上的 LlamaFactory：0.3.0\u00a0→\u00a00.2.0。",
    );
  });

  it("runs a Chinese name into the Chinese around it", () => {
    expect(zh.agentPlugins.useLibraryConfirmTitle("默认自进化工具包")).toBe(
      "改用插件库里的默认自进化工具包",
    );
    expect(zh.plugins.uninstallConfirmTitle("默认自进化工具包")).toBe("卸载默认自进化工具包");
    expect(zh.agentPlugins.useLibraryConfirmVersion("默认自进化工具包", "0.2.0")).toBe(
      "将用插件库中的默认自进化工具包 0.2.0 替换这个 Agent 上较新的副本。",
    );
    expect(zh.agentPlugins.useLibraryConfirmWarning("默认自进化工具包")).toContain(
      "这会用插件库里的默认自进化工具包覆盖这个 Agent 上较新的副本",
    );
    expect(zh.agentPlugins.useLibraryConfirmChange("默认自进化工具包", "0.3.0", "0.2.0")).toBe(
      "将用插件库中的版本替换这个 Agent 上的默认自进化工具包：0.3.0\u00a0→\u00a00.2.0。",
    );
  });

  it("keeps a space between a number and Chinese, adds one where the entry has none, and leaves an empty value alone", () => {
    expect(zh.plugins.pluginCount(3)).toBe("3 个插件");
    expect(cjk`在${"gpu-box"}上运行`).toBe("在 gpu-box 上运行");
    expect(cjk`在${"办公室"}上运行`).toBe("在办公室上运行");
    expect(cjk`在 ${"办公室"} 上运行`).toBe("在办公室上运行");
    expect(cjk`（${"LlamaFactory"}）`).toBe("（LlamaFactory）");
    expect(cjk`${"LlamaFactory"} ${"0.2.0"}`).toBe("LlamaFactory 0.2.0");
    expect(cjk`将被删除${""}。`).toBe("将被删除。");
  });
});
