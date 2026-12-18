/** Standalone path-spelling and disjointness checks for release composition. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { verifyComponentPaths } from "../pack-harness-release.mjs";

const WEB = "@prismshadow/penguin-web";
const HOST = "@prismshadow/penguin-host-linux-x64";
const LIB = "@prismshadow/penguin-library-demo";

it("accepts disjoint components with consistent ancestor directory spellings", () => {
  assert.doesNotThrow(() =>
    verifyComponentPaths([
      {
        name: HOST,
        relPaths: ["bin/penguin", "lib/package.json", "lib/plugins/app-plugins/package.json"],
      },
      {
        name: WEB,
        relPaths: ["web/index.html", "web/assets/icons/arrow.svg", "web/assets/icons/check.svg"],
      },
      {
        name: LIB,
        relPaths: ["lib/plugins/app-plugins/@prismshadow/penguin-library-demo/package.json"],
      },
    ]),
  );
});

it("rejects ancestor spelling, file/dir, duplicate, and forbidden-root collisions", () => {
  const cases = [
    {
      label: "implicit ancestor case spelling within component",
      components: [
        { name: WEB, relPaths: ["web/assets/Icons/arrow.svg", "web/assets/icons/check.svg"] },
      ],
      pattern: /path collision/,
    },
    {
      label: "implicit ancestor case spelling across components",
      components: [
        { name: HOST, relPaths: ["lib/Plugins/app-plugins/package.json"] },
        { name: LIB, relPaths: ["lib/plugins/app-plugins/@prismshadow/demo/package.json"] },
      ],
      pattern: /path collision/,
    },
    {
      label: "implicit ancestor NFC vs NFD spelling",
      components: [{ name: WEB, relPaths: ["web/caf\u00e9/a.svg", "web/cafe\u0301/b.svg"] }],
      pattern: /path collision/,
    },
    {
      label: "file before colliding ancestor directory",
      components: [{ name: WEB, relPaths: ["web/items", "web/Items/one.txt"] }],
      pattern: /path collision/,
    },
    {
      label: "ancestor directory before colliding file",
      components: [{ name: WEB, relPaths: ["web/Items/one.txt", "web/items"] }],
      pattern: /path collision/,
    },
    {
      label: "leaf filename case collision",
      components: [{ name: WEB, relPaths: ["web/Index.html", "web/index.html"] }],
      pattern: /path collision/,
    },
    {
      label: "leaf filename NFC vs NFD collision",
      components: [{ name: WEB, relPaths: ["web/caf\u00e9.svg", "web/cafe\u0301.svg"] }],
      pattern: /path collision/,
    },
    {
      label: "disjointness violation across components",
      components: [
        { name: HOST, relPaths: ["lib/shared.js"] },
        { name: LIB, relPaths: ["lib/shared.js"] },
      ],
      pattern: /disjointness violation/,
    },
    {
      label: "forbidden node root",
      components: [{ name: HOST, relPaths: ["node/bin/node"] }],
      pattern: /forbidden entry/,
    },
    {
      label: "forbidden data root",
      components: [{ name: HOST, relPaths: ["data/state.db"] }],
      pattern: /forbidden entry/,
    },
  ];

  for (const { label, components, pattern } of cases) {
    assert.throws(() => verifyComponentPaths(components), pattern, label);
  }
});
