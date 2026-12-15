import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { describe, expect, it } from "vitest";
import { blogAssetUrl } from "../src/lib/community-assets";
import { MD_COMPONENTS, REHYPE_PLUGINS, REMARK_PLUGINS } from "../src/pages/blog-post";

describe.each(["zh", "en"])("Router Lab (%s)", (lang) => {
  const body = readFileSync(join(__dirname, "../content/blog/router-lab." + lang + ".md"), "utf8");
  const html = renderToStaticMarkup(
    createElement(
      Markdown,
      {
        components: MD_COMPONENTS,
        remarkPlugins: REMARK_PLUGINS,
        rehypePlugins: REHYPE_PLUGINS,
      },
      body,
    ),
  );

  it("reserves the space for each localized workbench screenshot before it loads", () => {
    const images = html.match(/<img\b[^>]*>/g) ?? [];
    expect(images).toHaveLength(14);
    for (const tag of images) {
      expect(tag).toContain(blogAssetUrl("router-lab-"));
      expect(tag).toContain("-" + lang + '.webp"');
      expect(tag).toMatch(/\balt="[^"]+"/);
      const width = tag.match(/\bwidth="(\d+)"/)?.[1];
      const height = tag.match(/\bheight="(\d+)"/)?.[1];
      expect(tag).toContain("aspect-ratio:" + width + "/" + height);
    }
  });

  it("renders separate copy buttons for training and evaluation", () => {
    const prompts =
      html.match(/<figure[^>]*data-widget="router-lab-prompt"[^>]*>.*?<\/figure>/gs) ?? [];
    expect(prompts).toHaveLength(2);
    for (const prompt of prompts) {
      expect(prompt).toContain("<button");
      expect(prompt).toContain("router-lora-1");
    }
    expect(prompts[0]).toContain("router_train.json");
    expect(prompts[1]).toContain("300");
  });
});
