/**
 * The groups of the Patterns section (docs/ui-rewrite/progress.md, P3.3), in sidebar order. A
 * pattern page names its group in its frontmatter (`group: agent`); a page whose group is missing
 * here fails check-links, so a page is never hidden. A group with no written page is not shown.
 */
export const patternGroups: { id: string; title: { en: string; zh: string }; description: { en: string; zh: string } }[] = [
  {
    id: "basics",
    title: { en: "Basics", zh: "基础" },
    description: { en: "How a pattern page reads, and the choices every flow starts from.", zh: "模式页怎么读，以及每个流程都要先做的选择。" },
  },
  {
    id: "general",
    title: { en: "General", zh: "通用" },
    description: { en: "Flows every product has: messages, forms, loading, errors.", zh: "每个产品都有的流程：消息、表单、加载、错误。" },
  },
  {
    id: "agent",
    title: { en: "Agent", zh: "Agent" },
    description: { en: "How an agent asks, acts and reports, keyed to the AG-UI events.", zh: "Agent 如何请求、执行和汇报，按 AG-UI 事件组织。" },
  },
]
