// A plugin's switch field on its settings page.
//
// - Given a switch one of whose positions this machine cannot honour (the sandbox's "Temporary
//   directory writable" where the backends in use cannot close it), the switch is held and the
//   reason stands under it, in the page's language.
// - Given a switch whose manifest gives it a hint, the hint is not on screen: a switch has no
//   value to type, so its hint is explanation and sits behind the "?" beside the name.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PluginConfigEntry, PluginConfigField } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { ConfigField } from "@prismshadow/penguin-library-setting/web/plugin-config-field";

const FIELD: PluginConfigField = { type: "boolean", title: "Temporary directory writable" };
const REASON = "the sandbox backend in use here (dsh-local) cannot close the temporary directory";

const entry = (unavailable: boolean): PluginConfigEntry => ({
  name: "sandbox",
  configuration: { title: "Sandbox", properties: { writableTemp: FIELD } },
  values: { writableTemp: true },
  ...(unavailable
    ? {
        unavailable: [
          { field: "writableTemp", value: "false", reason: REASON, reasonZh: "无法关闭临时目录" },
        ],
      }
    : {}),
});

const draw = (
  unavailable: boolean,
  value: boolean,
  locale: "en" | "zh" = "en",
  field: PluginConfigField = FIELD,
) =>
  renderToStaticMarkup(
    createElement(ConfigField, {
      entry: entry(unavailable),
      name: "writableTemp",
      field,
      value,
      error: undefined,
      tableErrors: [],
      clearing: false,
      onChange: () => {},
      onClearingChange: () => {},
      disabled: false,
      locale,
    }),
  );

const switchTag = (html: string) => /<button[^>]*role="switch"[^>]*>/.exec(html)?.[0] ?? "";

describe("a switch with a position this machine cannot honour", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));

  // Held on while it stands on; left movable when already off (a backend went away since).
  it.each([
    [true, true, true],
    [true, false, false],
    [false, true, false],
  ])("unavailable %s, on %s: held %s", (unavailable, on, held) => {
    const html = draw(unavailable, on);
    expect(switchTag(html)).toContain(`aria-checked="${on}"`);
    expect(switchTag(html).includes('disabled=""')).toBe(held);
    expect(html.includes(`Off is not supported here: ${REASON}`)).toBe(unavailable);
  });

  it("names the reason in the page's language", () => {
    setActiveStrings(zh);
    try {
      expect(draw(true, true, "zh")).toContain("本机不支持关闭：无法关闭临时目录");
    } finally {
      setActiveStrings(en);
    }
  });
});

describe("a switch whose manifest gives it a hint", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));

  it("keeps the hint behind the '?' beside its name, off the page", () => {
    const html = draw(false, true, "en", { ...FIELD, hint: "Applies to sessions started after." });
    expect(html).toContain('aria-label="More info: Temporary directory writable"');
    expect(html).not.toContain("Applies to sessions started after.");
  });
});
