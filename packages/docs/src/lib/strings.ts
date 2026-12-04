/**
 * Docs UI copy (bilingual): this file holds the Chinese dictionary `zh` and the runtime
 * active dictionary `S`; the English dictionary lives in strings-en.ts (constrained to
 * the same shape by the `Strings` type). Locale switching is handled by the shared
 * SiteLocaleProvider (app.tsx), which calls `setActiveStrings`, and SiteLocaleScope remounts
 * the tree keyed by locale — keep `S.x` reads inside components. Doc page bodies are Markdown files under content/, not here.
 */
import type { DocsSectionDef } from "./nav";

export const zh = {
  siteName: "PenguinHarness",

  nav: {
    // The landing page's words for the site bar; which pages it shows, and in what order, is
    // the shared page list's (SITE_PAGES), the same on all three sites.
    home: "主页",
    blog: "博客",
    download: "下载",
    plugins: "插件",
    benchmarks: "评估集",
    leaderboards: "榜单",
    rfcs: "RFCs",
    amsp: "AMSP",
    rsiApi: "RSI API",
    docs: "文档",
    gallery: "主题包",
    more: "更多",
    github: "GitHub",
    openMenu: "打开菜单",
    closeMenu: "关闭菜单",
  },

  theme: {
    label: "主题",
    light: "浅色",
    dark: "深色",
    system: "跟随系统",
  },

  lang: {
    label: "语言",
    zh: "中文",
    en: "English",
    system: "跟随系统",
  },

  sections: {
    start: "开始",
    guides: "使用指南",
    advanced: "进阶功能",
    design: "工作原理",
    reference: "参考",
  } satisfies Record<DocsSectionDef["id"], string>,

  doc: {
    toc: "本页目录",
    copyMarkdown: "复制 Markdown",
    copied: "已复制",
    prev: "上一页",
    next: "下一页",
    notFound: "页面不存在",
    backHome: "返回文档首页",
    apiReference: "API 参考",
  },

  search: {
    open: "搜索文档",
    label: "搜索文档",
    placeholder: "搜索标题、章节和正文",
    start: "输入关键词搜索当前语言的全部文档",
    noResults: "没有找到相关文档",
    noResultsHint: "请尝试更短或不同的关键词",
    results: "搜索结果",
    close: "关闭搜索",
    keyboardHint: "使用上下方向键选择，按回车打开",
  },

  footer: {
    repo: "GitHub 仓库",
    license: "Apache-2.0 License",
    site: "产品主页",
    copyright: "© 2026 Prism Shadow，基于 Apache-2.0 协议开源",
  },
};

/** Dictionary shape (constrains the English dictionary so keys line up). */
export type Strings = typeof zh;

/**
 * Runtime active dictionary (live binding): the locale Provider calls setActiveStrings
 * to switch before render, and remounts the whole tree keyed by locale so every `S.x`
 * read reflects the current language.
 */
export let S: Strings = zh;

export function setActiveStrings(next: Strings): void {
  S = next;
}
