/**
 * Which sub-page of the Agent settings Plugins tab an address opens
 * (the agents feature's plugins-subpages.ts).
 *
 * - Given the `?tab=` value of a sub-page, the tab opens on that sub-page.
 * - Given no value, another tab's, a wrong-cased or an unknown one, it opens on its first.
 */
import { describe, expect, it } from "vitest";
import { resolvePluginsSubPage } from "@prismshadow/penguin-library-agent/web/agents/plugins-subpages";

describe("the Plugins tab's sub-page in the address", () => {
  it.each(["plugins", "skills", "hooks", "workbenches"] as const)(
    "?tab=%s opens that sub-page",
    (value) => {
      expect(resolvePluginsSubPage(value, "workbenches")).toBe(value);
    },
  );

  it.each([null, "", "tools", "Skills", "skill", "plugin"])(
    "?tab=%s opens the first sub-page",
    (value) => {
      expect(resolvePluginsSubPage(value)).toBe("plugins");
    },
  );
});
