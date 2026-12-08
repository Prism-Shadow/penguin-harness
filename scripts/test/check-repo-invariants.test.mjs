/**
 * Self-tests for `scripts/check-repo-invariants.mjs`.
 *
 * Each rule is exercised on a fresh temp tree against both a known violation and an allowed
 * exception so none of the guards can quietly go blind.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  checkBannedStyleDeps,
  checkBlogAssetUrls,
  checkChangelogUnreleased,
  checkCoreIsolation,
  checkDocPointers,
  checkLibraryServerBoundary,
  checkRetiredRfcs,
  checkSiteBundleIsolation,
} from "../check-repo-invariants.mjs";

const roots = [];

function makeTree(files) {
  const root = mkdtempSync(join(tmpdir(), "penguin-invariants-"));
  roots.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
  return root;
}

afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop(), { recursive: true, force: true });
});

describe("checkLibraryServerBoundary", () => {
  it("allows type-only @prismshadow/penguin-server/api imports inside library/*/src/web", () => {
    const root = makeTree({
      "library/demo/package.json": JSON.stringify({ name: "@prismshadow/penguin-library-demo" }),
      "library/demo/src/index.ts": `export const ok = 1;\n`,
      "library/demo/src/web/view.tsx": `import type { AgentSummary } from "@prismshadow/penguin-server/api";\nimport { type ModelInfo } from "@prismshadow/penguin-server/api";\nexport type X = [AgentSummary, ModelInfo];\n`,
    });
    assert.deepEqual(checkLibraryServerBoundary(root), []);
  });

  it("rejects server deps in manifests, non-web imports, and value or non-api web imports", () => {
    const root = makeTree({
      "library/demo/package.json": JSON.stringify({
        dependencies: { "@prismshadow/penguin-server": "workspace:*" },
      }),
      "library/demo/src/service.ts": `import type { X } from "@prismshadow/penguin-server/api";\n`,
      "library/demo/src/web/bad-value.ts": `import { createApp } from "@prismshadow/penguin-server/api";\n`,
      "library/demo/src/web/bad-sub.ts": `import type { Foo } from "@prismshadow/penguin-server/model-catalog";\n`,
    });
    const hits = checkLibraryServerBoundary(root);
    assert.equal(hits.length, 4, hits.join("\n"));
  });
});

describe("checkCoreIsolation", () => {
  it("ignores comments and allows gateway hostnames in app-attribution.ts", () => {
    const root = makeTree({
      "packages/core/src/notes.ts": `// e.g. gpt-5, api.openai.com, OPENAI_API_KEY, @prismshadow/penguin-server\nexport const x = "generic";\n`,
      "packages/core/src/llm/app-attribution.ts": `export const GW = "openrouter.ai";\n`,
    });
    assert.deepEqual(checkCoreIsolation(root), []);
  });

  it("rejects host imports, vendor hostnames, model ids, and *_API_KEY literals in core", () => {
    const root = makeTree({
      "packages/core/src/bad.ts": [
        `import { x } from "@prismshadow/penguin-server";`,
        `export const host = "https://api.deepseek.com/v1";`,
        `export const model = "claude-sonnet-4";`,
        `export const key = process.env["OPENAI_API_KEY"];`,
      ].join("\n"),
    });
    const hits = checkCoreIsolation(root);
    assert.equal(hits.length, 4, hits.join("\n"));
  });
});

describe("checkBannedStyleDeps", () => {
  it("rejects clsx/tailwind-merge/cva in frontend package manifests", () => {
    const root = makeTree({
      "packages/web/package.json": JSON.stringify({ dependencies: { clsx: "^2.0.0" } }),
      "packages/ui/package.json": JSON.stringify({
        devDependencies: { "tailwind-merge": "^2.0.0" },
      }),
    });
    assert.equal(checkBannedStyleDeps(root).length, 2);
  });
});

describe("checkSiteBundleIsolation", () => {
  it("forbids importing GlyphIcon or MenuItem into public site sources", () => {
    const root = makeTree({
      "packages/landing/src/nav.tsx": `import { GlyphIcon } from "@prismshadow/penguin-ui";\n`,
      "packages/ui/src/components/site/menu.tsx": `import { MenuItem as Row } from "../overlays/menu";\n`,
      "packages/docs/src/ok.tsx": `import { MenuRow } from "@prismshadow/penguin-ui/site";\n`,
    });
    assert.equal(checkSiteBundleIsolation(root).length, 2);
  });
});

describe("checkChangelogUnreleased", () => {
  it("accepts a valid bilingual pair including 6-digit hex colors", () => {
    const root = makeTree({
      "changelog/unreleased/2026-12-07-sample.md": [
        "# Sample change",
        "",
        "- **Date:** 2026-12-07",
        "- **Type:** fix",
        "- **Scope:** `core`",
        "- **PR:** [#123](https://github.com/Prism-Shadow/penguin-harness/pull/123)",
        "",
        "[中文版](2026-12-07-sample.zh.md)",
        "",
        "Adjusted color #202020 cleanly.",
        "",
        "## Details",
        "",
        "Fixed it.",
      ].join("\n"),
      "changelog/unreleased/2026-12-07-sample.zh.md": [
        "# 示例修复",
        "",
        "- **Date:** 2026-12-07",
        "- **Type:** fix",
        "- **Scope:** `core`",
        "- **PR:** [#123](https://github.com/Prism-Shadow/penguin-harness/pull/123)",
        "",
        "[English](2026-12-07-sample.md)",
        "",
        "调整了颜色 #202020。",
        "",
        "## 细节",
        "",
        "已修复。",
      ].join("\n"),
    });
    assert.deepEqual(checkChangelogUnreleased(root), []);
  });

  it("rejects INDEX.md, missing pair, out-of-order metadata, bare #N, forbidden H2, and missing Compatibility", () => {
    const root = makeTree({
      "changelog/INDEX.md": "# index\n",
      "changelog/unreleased/2026-12-07-bad.md": [
        "# Bad",
        "",
        "- **Type:** fix",
        "- **Date:** 2026-12-07",
        "- **Scope:** `web`",
        "- **Breaking:** drops legacy flag",
        "",
        "Fixes #42.",
        "",
        "## Why",
        "",
        "Because.",
      ].join("\n"),
    });
    const hits = checkChangelogUnreleased(root);
    assert.ok(hits.some((h) => h.includes("index files are forbidden")));
    assert.ok(hits.some((h) => h.includes("missing bilingual counterpart")));
    assert.ok(hits.some((h) => h.includes("out of order")));
    assert.ok(hits.some((h) => h.includes("bare reference #42")));
    assert.ok(hits.some((h) => h.includes('forbidden reasoning heading "## Why"')));
    assert.ok(hits.some((h) => h.includes("## Compatibility")));
  });
  it("rejects self-linking or missing counterpart links in changelog/unreleased", () => {
    const root = makeTree({
      "changelog/unreleased/2026-12-07-self.md": [
        "# Title",
        "",
        "- **Date:** 2026-12-07",
        "- **Type:** fix",
        "- **Scope:** `core`",
        "",
        "Forgot counterpart link.",
      ].join("\n"),
      "changelog/unreleased/2026-12-07-self.zh.md": [
        "# 标题",
        "",
        "- **Date:** 2026-12-07",
        "- **Type:** fix",
        "- **Scope:** `core`",
        "",
        "[English](2026-12-07-self.zh.md)",
        "",
        "自指链接。",
      ].join("\n"),
    });
    const hits = checkChangelogUnreleased(root);
    assert.ok(hits.some((h) => h.includes("missing markdown link to bilingual counterpart")));
    assert.ok(hits.some((h) => h.includes("counterpart link points to itself")));
  });
});

describe("checkRetiredRfcs, checkBlogAssetUrls & checkDocPointers", () => {
  it("flags PRFC-0013, raw.githubusercontent image embeds, and dead .agents/ doc pointers", () => {
    const root = makeTree({
      "rfcs/PRFC-0013-hmr.md": "# retired\n",
      "packages/landing/content/blog/post.en.md": [
        "![shot](https://raw.githubusercontent.com/org/repo/main/a.png)",
        '<img src="https://raw.githubusercontent.com/org/repo/main/b.png" />',
        "![ok](/blog-assets/ok-en.png)",
        "[^1]: [ref](https://raw.githubusercontent.com/rust-lang/rfcs/master/0000-template.md)",
      ].join("\n"),
      "changelog/README.md":
        "See [dead](../.agents/skills/gone/SKILL.md) and [ok](https://github.com/Prism-Shadow/penguin-harness/blob/v0.2.16/.agents/skills/gone/SKILL.md).\n",
      ".agents/scripts/remote-test.sh": "#!/bin/sh\n",
      "AGENTS.md": "Script: `.agents/scripts/remote-test.sh`\n",
    });
    assert.equal(checkRetiredRfcs(root).length, 1);
    assert.equal(checkBlogAssetUrls(root).length, 2);
    assert.equal(checkDocPointers(root).length, 1);
  });
});
