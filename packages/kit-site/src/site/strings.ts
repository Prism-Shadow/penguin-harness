import type { Lang } from "./prefs"

const en = {
  siteName: "Penguin Kit",
  nav: { docs: "Docs", components: "Components", tokens: "Tokens" },
  search: "Search docs…",
  searchEmpty: "No results.",
  getStarted: "Get Started",
  componentsGroup: "Components",
  onThisPage: "On This Page",
  preview: "Preview",
  englishOnly: "",
  descriptionsEnglish: "",
  code: "Code",
  copy: "Copy",
  copied: "Copied",
  copyPage: "Copy Page",
  pendingDemo: "This example is being rebuilt for the kit.",
  previous: "Previous",
  pager: "Previous and next component",
  next: "Next",
  toggleMode: "Toggle color mode",
  language: "Language",
  github: "GitHub",
  menu: "Menu",
  mainNav: "Main",
  docsNav: "Docs",
  docsAside: "Documentation",
  heroTitle: "The interface kit for agent tools",
  heroLead:
    "Base UI components with the shadcn/ui API your agents already know, in the PenguinHarness design language. Dense where it needs to be, calm everywhere else.",
  heroPrimary: "Get started",
  heroSecondary: "Browse components",
}

export type Strings = typeof en

const zh: Strings = {
  siteName: "Penguin Kit",
  nav: { docs: "文档", components: "组件", tokens: "设计变量" },
  search: "搜索文档…",
  searchEmpty: "没有结果。",
  getStarted: "开始",
  componentsGroup: "组件",
  onThisPage: "本页内容",
  preview: "预览",
  englishOnly: "本页内容暂为英文。",
  descriptionsEnglish: "组件说明与组件页暂为英文。",
  code: "代码",
  copy: "复制",
  copied: "已复制",
  copyPage: "复制本页",
  pendingDemo: "这个示例正在为 kit 重写。",
  previous: "上一页",
  pager: "上一个和下一个组件",
  next: "下一页",
  toggleMode: "切换明暗模式",
  language: "语言",
  github: "GitHub",
  menu: "菜单",
  mainNav: "主导航",
  docsNav: "文档导航",
  docsAside: "文档",
  // keep-all on the hero only breaks at spaces and the zero-width space, so 打造 stays whole.
  heroTitle: "为 Agent 工具\u200b打造的界面组件库",
  heroLead:
    "基于 Base UI，API 与 shadcn/ui 一致，Agent 一写就对；视觉采用 PenguinHarness 的设计语言，该密的地方密，其余地方安静。",
  heroPrimary: "开始使用",
  heroSecondary: "浏览组件",
}

export const strings: Record<Lang, Strings> = { en, zh }
