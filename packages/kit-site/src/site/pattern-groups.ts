/**
 * The groups of the Patterns section (docs/ui-rewrite/progress.md, P3.3), in sidebar order. A
 * pattern page names its group in its frontmatter (`group: agent`); a page whose group is missing
 * here fails check-links, so a page is never hidden. A group with no written page is not shown.
 */
export const patternGroups: { id: string; title: { en: string; zh: string }; description: { en: string; zh: string } }[] = [
  {
    id: "general",
    title: { en: "General", zh: "通用" },
    description: { en: "Choices every product makes: where content opens, how it tells people things.", zh: "每个产品都要做的选择：内容在哪打开、消息怎么告知。" },
  },
  {
    id: "agent",
    title: { en: "Agent", zh: "Agent" },
    description: { en: "How an agent asks, acts and reports, keyed to the AG-UI events.", zh: "Agent 如何请求、执行和汇报，按 AG-UI 事件组织。" },
  },
]
