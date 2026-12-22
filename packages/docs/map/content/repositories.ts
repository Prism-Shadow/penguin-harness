import type { MapNodeInput } from "../src/types";

/** Repositories: the public ones, and what each holds. */
export const nodes: MapNodeInput[] = [
  {
    id: "repositories",
    parent: null,
    kind: "region",
    title: { zh: "仓库", en: "Repositories" },
    line: {
      zh: "公开的代码都在哪里，各放什么。",
      en: "Where the public code lives, and what each part holds.",
    },
    status: "shipped",
    weight: 1,
    stat: { label: { zh: "个仓库", en: "repositories" }, from: "count:repositories" },
  },
];
