/** The words of the site round the documents. */
const zh = {
  title: "公司文档",
  search: "搜索文档",
  results: (n: number) => `${n} 处匹配`,
  nothing: "没有匹配的内容",
  from: "来源",
  ask: "提问",
  placeholder: "向文档提问",
  send: "发送",
  sources: "依据",
  none: "文档中没有相关内容。可以换个说法，或补充文件后再问。",
  more: "继续提问",
  pages: "目录",
  close: "收起",
  page: "页面",
};
const en: typeof zh = {
  title: "Company docs",
  search: "Search docs",
  results: (n) => (n === 1 ? "1 match" : `${n} matches`),
  nothing: "No matches",
  from: "Source",
  ask: "Ask",
  placeholder: "Ask the docs",
  send: "Send",
  sources: "Sources",
  none: "The docs don't cover this. Try other words, or add a file that does.",
  more: "Ask next",
  pages: "Contents",
  close: "Close",
  page: "Page",
};
export const STRINGS = { zh, en };
