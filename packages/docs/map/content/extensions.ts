import type { MapNodeInput } from "../src/types";

/** Extensions: how an ability gets in without a change to the core. */
export const nodes: MapNodeInput[] = [
  {
    id: "extensions",
    parent: null,
    kind: "region",
    title: { zh: "扩展", en: "Extensions" },
    line: {
      zh: "不改核心代码，也能加上新能力。",
      en: "New abilities, without touching the core.",
    },
    status: "shipped",
    weight: 1,
    stat: { label: { zh: "个插件", en: "plugins" }, from: "count:plugins" },
  },
];
