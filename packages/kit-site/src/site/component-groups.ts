/**
 * The component index's groups, in the order and with the names of docs/ui-rewrite/inventory.md.
 * A page missing here still shows, under "Other", so a new component is never hidden.
 */
export const componentGroups: { id: string; title: { en: string; zh: string }; slugs: string[] }[] = [
  { id: "actions", title: { en: "Actions", zh: "操作" }, slugs: ["button", "button-group", "toggle", "toggle-group", "kbd"] },
  {
    id: "forms",
    title: { en: "Forms", zh: "表单" },
    slugs: [
      "field",
      "label",
      "input",
      "input-group",
      "textarea",
      "select",
      "native-select",
      "combobox",
      "checkbox",
      "radio-group",
      "switch",
      "slider",
      "input-otp",
      "date-picker",
      "calendar",
    ],
  },
  {
    id: "data-display",
    title: { en: "Data display", zh: "数据展示" },
    slugs: ["card", "item", "table", "data-table", "badge", "avatar", "typography", "empty", "skeleton", "chart", "description-list", "meta-line", "stat", "animated-number", "elapsed-time", "tree", "file-icon", "icon", "timeline", "entity-card", "image", "clamped-text"],
  },
  { id: "feedback", title: { en: "Feedback", zh: "反馈" }, slugs: ["alert", "progress", "spinner", "toast", "status", "staged-progress"] },
  {
    id: "overlays",
    title: { en: "Overlays", zh: "浮层" },
    slugs: ["dialog", "alert-dialog", "sheet", "drawer", "popover", "hover-card", "tooltip", "dropdown-menu", "context-menu", "menubar", "command"],
  },
  {
    id: "navigation",
    title: { en: "Navigation and layout", zh: "导航与布局" },
    slugs: [
      "tabs",
      "accordion",
      "collapsible",
      "breadcrumb",
      "pagination",
      "navigation-menu",
      "sidebar",
      "resizable",
      "scroll-area",
      "separator",
      "aspect-ratio",
      "carousel",
      "direction",
      "stepper",
      "toc",
      "sortable-list",
    ],
  },
  { id: "content", title: { en: "Content", zh: "内容" }, slugs: ["code-block", "citation"] },
  {
    id: "chat",
    title: { en: "Chat and agent", zh: "对话与智能体" },
    slugs: ["message-scroller", "message", "bubble", "attachment", "trace", "questionnaire", "marker"],
  },
]
