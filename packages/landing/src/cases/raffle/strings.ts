/** The words of the raffle and its sample guests, in both languages. */
const zh = {
  title: "2027 年会抽奖",
  guests: (n: number) => `${n} 位同事`,
  draw: "开始抽奖",
  stop: "停",
  again: "重抽此奖",
  turning: "抽取中",
  prizes: [
    { name: "一等奖", gift: "双人海岛游", count: 1 },
    { name: "二等奖", gift: "降噪耳机", count: 3 },
    { name: "三等奖", gift: "保温杯", count: 5 },
  ],
  left: (won: number, count: number) => `已抽出 ${won} / ${count}`,
  congrats: "恭喜",
  film: "祝贺片",
  filmTitle: "感谢一年来的每一位",
  filmEnd: "新的一年，继续向前",
  replay: "重播",
  close: "关闭",
  list: "名单",
  listHint: "每行一个名字",
  save: "保存",
  tooFew: (n: number) => `至少需要 ${n} 个名字`,
  reset: "全部重来",
};

export type Words = typeof zh;

const en: Words = {
  title: "Holiday raffle 2027",
  guests: (n) => `${n} guests`,
  draw: "Start the draw",
  stop: "Stop",
  again: "Draw again",
  turning: "Drawing",
  prizes: [
    { name: "1st prize", gift: "Island trip", count: 1 },
    { name: "2nd prize", gift: "Headphones", count: 3 },
    { name: "3rd prize", gift: "Travel mug", count: 5 },
  ],
  left: (won, count) => `${won} of ${count} drawn`,
  congrats: "Congratulations",
  film: "Winners’ film",
  filmTitle: "Thank you, every one of you",
  filmEnd: "Here’s to the next year",
  replay: "Play again",
  close: "Close",
  list: "Guest list",
  listHint: "One name per line",
  save: "Save",
  tooFew: (n) => `At least ${n} names are needed`,
  reset: "Start over",
};

export const words = (lang: "zh" | "en"): Words => (lang === "zh" ? zh : en);

const FAMILY =
  "林陈沈周许何吕施孔曹严华金魏陶姜戚谢邹喻柏窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳".split(
    "",
  );
const GIVEN =
  "书瑶 子墨 雨桐 嘉宁 思远 若曦 明哲 知夏 景行 安然 乐怡 承宇 清越 星野 南乔 舒窈 云帆 予安 晴川 慕白 亦凡 初晴 怀瑾 以沫 听澜 望舒 言蹊 念一 青禾 修远".split(
    " ",
  );
const FIRST =
  "Ada Ben Cleo Dan Elif Finn Gwen Hugo Iris Jonas Kaya Liam Mina Noah Olga Paul Quinn Rosa Sam Tess Uma Vera Will Yara Zoe Anton Bea Carl Dora Emil".split(
    " ",
  );
const LAST =
  "Abbot Brook Cole Dale Ellis Frost Grove Hale Ives Jarvis Knox Lowe Marsh North Oakes Penn Reed Stone Thorn Vale Ward York Birch Clay Dunn".split(
    " ",
  );

/** Invented guests: no two alike. */
export function guests(lang: "zh" | "en"): string[] {
  const [a, b, space] = lang === "zh" ? [FAMILY, GIVEN, ""] : [FIRST, LAST, " "];
  return Array.from({ length: 320 }, (_, i) =>
    [a[i % a.length], b[(i * 7 + Math.floor(i / a.length)) % b.length]].join(space),
  );
}
