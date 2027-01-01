/** Words of the model row, in both languages. */
const WORDS = {
  zh: { models: "支持的模型来源", more: "以及更多" },
  en: { models: "Supported model providers", more: "and more" },
};

export const modelRowStrings = (locale: "zh" | "en") => WORDS[locale];
