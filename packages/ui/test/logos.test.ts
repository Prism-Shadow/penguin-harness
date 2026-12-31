/**
 * The logos: a preset provider draws its brand mark in currentColor, an unknown group id the
 * generic cube on a tile of its own colour, inked through one scheme-following value and never a
 * letter, and the penguin emblem the asset its caller names.
 */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { avatarTile } from "../src/components/icons/avatars/avatar";
import { PenguinLogo } from "../src/components/icons/logos/penguin-logo";
import { ProviderLogo } from "../src/components/icons/logos/provider-logo";
import { renderStatic } from "../src/testing";

describe("ProviderLogo", () => {
  it("draws a preset vendor's mark in currentColor", () => {
    const html = renderStatic(createElement(ProviderLogo, { provider: "anthropic" }));
    expect(html).toContain('fill="currentColor"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("<text");
  });

  it("draws a user-defined group as the cube on its own tint, with no letter and no dark-mode class", () => {
    const html = renderStatic(createElement(ProviderLogo, { provider: "team-proxy" }));
    const cube = renderStatic(createElement(ProviderLogo, { provider: "custom" }));
    // The preset cube's own strokes, drawn inside the group's tile.
    for (const d of cube.match(/<path d="[^"]+"/g)!) expect(html).toContain(d);
    expect(html).toContain(`stroke:${avatarTile("team-proxy").ink}`);
    expect(html).toContain(`fill="${avatarTile("team-proxy").bg}"`);
    expect(html).not.toContain("<text");
    expect(html).not.toContain("dark:");
  });

  it("tells two user-defined groups apart by their tile's colour", () => {
    const a = renderStatic(createElement(ProviderLogo, { provider: "team-proxy" }));
    const b = renderStatic(createElement(ProviderLogo, { provider: "local-vllm" }));
    expect(a).not.toBe(b);
  });
});

describe("PenguinLogo", () => {
  it("shows the asset the app names, decoratively", () => {
    const html = renderStatic(createElement(PenguinLogo, { src: "/penguin-logo.svg" }));
    expect(html).toContain('src="/penguin-logo.svg"');
    expect(html).toContain('alt=""');
    expect(html).toContain('aria-hidden="true"');
  });
});
