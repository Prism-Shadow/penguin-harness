/** Floe's words outside its blocks: its own zh and en tables, read through the plugin face's live view. */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

const zh = {
  offer: {
    title: "浮冰",
    promise: "回复里可以直接出现图表、表单和能动手试的小计算器。",
  },
};

const en: typeof zh = {
  offer: {
    title: "Floe",
    promise: "Replies can show charts, forms and small calculators you can use in the chat.",
  },
};

export const S = defineStrings({ zh, en });
