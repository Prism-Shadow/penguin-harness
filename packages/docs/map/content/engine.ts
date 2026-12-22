import type { MapNodeInput } from "../src/types";

/** Engine: how one Task runs, and what is left on disk. */
export const nodes: MapNodeInput[] = [
  {
    id: "engine",
    parent: null,
    kind: "region",
    title: { zh: "引擎", en: "Engine" },
    line: {
      zh: "一条消息怎样变成做完的事和一份记录。",
      en: "How a message becomes finished work and a record of it.",
    },
    status: "shipped",
    weight: 1,
    stat: { label: { zh: "个包", en: "packages" }, from: "count:packages" },
  },
];
