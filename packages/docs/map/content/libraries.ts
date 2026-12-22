import type { MapNodeInput } from "../src/types";

/** Libraries: the domain code under the abilities, drawn in its real layers. */
export const nodes: MapNodeInput[] = [
  {
    id: "libraries",
    parent: null,
    kind: "region",
    title: { zh: "库", en: "Libraries" },
    line: {
      zh: "每个领域一个库，下层不知道上层存在。",
      en: "One library per domain; a lower layer never knows the upper one.",
    },
    status: "shipped",
    weight: 1,
    stat: { label: { zh: "个库", en: "libraries" }, from: "count:libraries" },
  },
];
