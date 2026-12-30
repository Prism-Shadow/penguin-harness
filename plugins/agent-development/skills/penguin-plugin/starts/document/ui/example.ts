// The example the app opens with, so that its first look shows it at work. One press removes it.
// Change it to the task: things the user would sell. Customers stay plainly made up.
import type { KitLocale } from "@prismshadow/penguin-kit";

export type Product = {
  id: string;
  name: string;
  detail: string;
  price: number;
  example?: boolean;
};
/** A product as it stands on a quote, with its name and price of that day. */
export type Line = Product & { count: number };
export type Quote = {
  id: string;
  currency: string;
  number: string;
  from: string;
  fromContact: string;
  to: string;
  toContact: string;
  date: string;
  until: string;
  /** In percent of the subtotal. */
  tax: number;
  note: string;
  lines: Line[];
};
/** `quote` is the one being written. `earlier` are finished sheets, the newest first: only read. */
export type Book = { products: Product[]; quote: Quote; earlier: Quote[] };

const day = (from: Date, days = 0) => {
  const then = new Date(from);
  then.setDate(then.getDate() + days);
  return then.toLocaleDateString("sv");
};
export const blank = (locale: KitLocale): Quote => ({
  id: crypto.randomUUID(),
  currency: locale === "zh" ? "CNY" : "USD",
  number: "Q-001",
  from: "",
  fromContact: "",
  to: "",
  toContact: "",
  date: day(new Date()),
  until: day(new Date(), 30),
  tax: 0,
  note: "",
  lines: [],
});

const TAX = 13;
const WORDS = {
  en: {
    from: "Example company",
    fromContact: "1 Example Street",
    to: "Example customer",
    toContact: "2 Sample Road, Example City",
    note: "Prices are valid until the day above. Delivery is not included.",
    products: [
      ["Printer paper, A4", "500 sheets", 6.5],
      ["Ballpoint pens", "Box of 12, black", 9.2],
      ["Sticky notes", "5 pads, 76 × 76 mm", 4.8],
      ["Notebook, A5", "192 pages, lined", 7.4],
      ["Desk lamp", "Dimmable, 5 W", 39],
      ["Monitor, 27 inch", "4K, adjustable", 329],
      ["Keyboard and mouse", "Wireless", 45],
      ["Docking station", "USB-C, 90 W", 89],
    ],
  },
  zh: {
    from: "示例公司",
    fromContact: "示例路 1 号",
    to: "示例客户",
    toContact: "示例市样品路 2 号",
    note: "以上价格在有效期内有效，不含运费。",
    products: [
      ["A4 打印纸", "500 张 / 包", 26.5],
      ["黑色圆珠笔", "12 支 / 盒", 18],
      ["便利贴", "76 × 76 mm，5 本装", 12.5],
      ["A5 笔记本", "192 页，横线", 32],
      ["台灯", "可调光，5 W", 189],
      ["27 英寸显示器", "4K，可升降", 1899],
      ["无线键鼠套装", "2.4G 和蓝牙", 149],
      ["USB-C 扩展坞", "90 W 供电", 269],
    ],
  },
} as const;

/** How many of which product the example quote has. */
const COUNTS = [6, 3, 0, 0, 0, 2, 0, 2];

export function example(locale: KitLocale): Book {
  const { products: named, ...words } = WORDS[locale];
  const products = named.map(([name, detail, price], i): Product => ({
    id: `example-${i + 1}`,
    name,
    detail,
    price,
    example: true,
  }));
  const lines = products.map((one, i) => ({ ...one, count: COUNTS[i] ?? 0 }));
  return {
    products,
    quote: {
      ...blank(locale),
      id: "example",
      ...words,
      tax: TAX,
      lines: lines.filter((line) => line.count > 0),
    },
    earlier: [],
  };
}

const TEXTS = ["from", "fromContact", "to", "toContact", "note"] as const;
/** Is this text still the example's, word for word? */
const isExample = (quote: Quote, key: (typeof TEXTS)[number]) =>
  quote[key] === WORDS.en[key] || quote[key] === WORDS.zh[key];
/** With a customer of their own on it, a quote is the person's, whatever else it has. */
const isTheirs = (quote: Quote) => quote.to !== "" && !isExample(quote, "to");

/** Nothing on it that would be missed. `last` is the quote its first texts were taken over from. */
export const isBlank = (quote: Quote, last?: Quote) =>
  quote.lines.length === 0 && TEXTS.every((key) => ["", last?.[key]].includes(quote[key]));

/** What is still empty on a quote, from another one. What is on it already stays. */
export function fill(quote: Quote, from: Quote): Quote {
  const filled = { ...quote, tax: quote.tax || from.tax };
  for (const key of TEXTS) filled[key] ||= from[key];
  const missing = from.lines.filter((line) => !quote.lines.some((each) => each.id === line.id));
  return { ...filled, lines: [...missing, ...quote.lines] };
}

/** The book without what still is the example. What somebody has entered themselves stays. */
export function withoutExample({ products, quote, earlier }: Book): Book {
  const own = <T extends Product>(list: T[]) => list.filter((one) => !one.example);
  /** The person's now, with the lines they chose from the example. */
  const kept = (one: Quote): Quote => ({
    ...one,
    lines: one.lines.map(({ example: _, ...line }) => line),
  });
  function clean(one: Quote): Quote {
    const cleaned = { ...one, lines: own(one.lines) };
    for (const key of TEXTS) if (isExample(one, key)) cleaned[key] = "";
    if (cleaned.lines.length === 0 && one.tax === TAX) cleaned.tax = 0;
    return cleaned;
  }
  return {
    products: own(products),
    quote: isTheirs(quote) ? kept(quote) : clean(quote),
    earlier: earlier.filter((one) => isTheirs(one) || own(one.lines).length > 0).map(kept),
  };
}
