/** The words of the raffle, its prizes and its sample guests. */
import type { Credit } from "./shots";

/** From the grand prize down; `count`: how many win it. */
export const PRIZES = [
  { name: "Grand prize", gift: "Trip for two to Hawaii", count: 1 },
  { name: "2nd prize", gift: "Wireless headphones", count: 3 },
  { name: "3rd prize", gift: "An extra day off", count: 5 },
];

export const T = {
  title: "Holiday Party Raffle",
  guests: (n: number) => `${n} ${n === 1 ? "person" : "people"} in the draw`,
  draw: "Start the draw",
  stop: "Stop",
  again: "Draw again",
  turning: "Drawing",
  left: (won: number, count: number) => `${won} of ${count} drawn`,
  congrats: "Congratulations",
  film: {
    name: "Winners’ film",
    title: "Holiday Party",
    subtitle: "And the winners are",
    end: "Happy holidays",
    farewell: "Thank you for a great year",
    replay: "Play again",
    shows: (credits: Credit[]) =>
      credits.map(({ prize, gift, names }) => `${prize}, ${gift}: ${names.join(", ")}.`).join(" "),
  },
  close: "Close",
  list: "Guest list",
  listHint: "One name per line",
  save: "Save",
  tooFew: (n: number) => `At least ${n} names are needed`,
  reset: "Start over",
};

/** First and last names that go together: eight of each. */
const NAMES = [
  "James Emily Tyler Hannah Andre Grace Jamal Olivia|Thompson Johnson Miller Davis Brooks Jackson Larson Bennett",
  "Carlos Sofia Diego Isabel Mateo Camila Luis Elena|Garcia Rodriguez Martinez Rivera Torres Morales Castillo Vega",
  "Priya Raj Aisha Omar Anjali Arjun Leila Samir|Patel Singh Khan Shah Hassan Mehta Rahman Nasser",
  "Mei Kevin Linh Yuna Daniel Amy Kenji Jason|Chen Nguyen Kim Tanaka Park Wong Tran Liu",
  "Kwame Imani Rachel Noah Anya Patrick Zora Ben|Okafor Cohen Mensah Novak O’Brien Begay Kowalski Levin",
].map((row) => row.split("|").map((half) => half.split(" ")));

/** Invented guests: no two alike. */
export const GUESTS: string[] = Array.from({ length: 320 }, (_, i) => {
  const [first, last] = NAMES[i % NAMES.length]!;
  const k = Math.floor(i / NAMES.length);
  return `${first![k % 8]} ${last![(k * 3 + Math.floor(k / 8)) % 8]}`;
});
