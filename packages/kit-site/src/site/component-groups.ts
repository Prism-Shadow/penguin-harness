/**
 * The component index's groups, in the order and with the names of docs/ui-rewrite/inventory.md.
 * A page missing here still shows, under "Other", so a new component is never hidden.
 */
export const componentGroups: { id: string; title: { en: string; zh: string }; slugs: string[] }[] = [
  { id: "actions", title: { en: "Actions", zh: "操作" }, slugs: ["button", "button-group", "toggle", "toggle-group", "copy-button", "kbd", "link"] },
  {
    id: "forms",
    title: { en: "Forms", zh: "表单" },
    slugs: [
      "field",
      "label",
      "input",
      "input-group",
      "search-input",
      "password-input",
      "textarea",
      "number-input",
      "select",
      "native-select",
      "combobox",
      "checkbox",
      "radio-group",
      "switch",
      "slider",
      "input-otp",
      "segmented",
      "tag-input",
      "hotkey-input",
      "date-picker",
      "calendar",
      "color-picker",
      "rating",
      "file-upload",
    ],
  },
  {
    id: "data-display",
    title: { en: "Data display", zh: "数据展示" },
    slugs: ["card", "item", "glide-highlight", "motion-list", "table", "data-table", "badge", "avatar", "typography", "empty", "skeleton", "chart", "description-list", "meta-line", "stat", "animated-number", "elapsed-time", "tree", "file-icon", "icon", "timeline", "entity-card", "image", "clamped-text", "truncate"],
  },
  { id: "feedback", title: { en: "Feedback", zh: "反馈" }, slugs: ["alert", "progress", "usage-bar", "spinner", "toast", "status", "staged-progress"] },
  {
    id: "overlays",
    title: { en: "Overlays", zh: "浮层" },
    slugs: ["dialog", "alert-dialog", "sheet", "drawer", "popover", "info-popover", "hover-card", "tooltip", "dropdown-menu", "context-menu", "menubar", "command"],
  },
  {
    id: "navigation",
    title: { en: "Navigation and layout", zh: "导航与布局" },
    slugs: [
      "tabs",
      "accordion",
      "collapsible",
      "fold",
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
  { id: "content", title: { en: "Content", zh: "内容" }, slugs: ["code-block", "markdown", "diff", "log-view", "code-editor", "mermaid", "math-formula", "html-preview", "find-bar", "editable-text", "citation", "qr-code", "video", "emoji-picker"] },
  {
    id: "chat",
    title: { en: "Chat and agent", zh: "对话与 Agent" },
    slugs: ["message-scroller", "message", "bubble", "prompt-input", "attachment", "reasoning", "tool", "confirmation", "permission-rule", "trace", "plan", "questionnaire", "marker", "suggestions", "context", "model-selector", "subagent-chip", "subagent-tree", "compaction", "changes", "chat-header"],
  },
  // app shell build-out (Section and TabBar belong under Navigation and layout, FloatingPanel under
  // Overlays in inventory.md; kept here so the merge touches one line)
  {
    id: "app-shell",
    title: { en: "App shell", zh: "应用框架" },
    slugs: ["app-shell", "title-bar", "page-header", "section", "inset-group", "settings-hero", "dock", "tab-bar", "floating-panel", "floating-ball"],
  },
]
