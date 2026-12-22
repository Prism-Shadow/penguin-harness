// A plugin's switch field on its settings page.
//
// - Given a switch one of whose positions this machine cannot honour (the sandbox's "Temporary
//   directory writable" where the backends in use cannot close it), the switch is held and the
//   reason stands under it, in the page's language.
// - Given a switch whose manifest gives it a hint, the hint is on screen under its name, with its
//   description: a Settings row's explanation is its description (the owner's ruling of
//   2026-12-22), and there is no "?".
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

const switchTag = (html: string) => /<[a-z]+[^>]*role="switch"[^>]*>/.exec(html)?.[0] ?? "";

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

  it("shows the hint under its name, after its description, with no '?'", () => {
    const html = draw(false, true, "en", {
      ...FIELD,
      description: "Lets commands write to /tmp.",
      hint: "Applies to sessions started after.",
    });
    expect(html).toContain("Lets commands write to /tmp. Applies to sessions started after.");
    expect(html).toContain('data-slot="item-description"');
    expect(html).not.toContain("More info:");
  });
});
