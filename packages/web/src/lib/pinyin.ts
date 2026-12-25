/** The pinyin initials of Chinese text: what search matches, and what an id is made from. */

/** The letters each pinyin initial starts at, in the pinyin collation's order (no i, u, v). */
const PINYIN_BOUNDS = "阿八嚓哒妸发旮哈讥咔垃妈拏噢妑七呥仨他屲夕丫帀";
const PINYIN_LETTERS = "abcdefghjklmnopqrstwxyz";
let collator: Intl.Collator | null = null;

/** A Han character's pinyin initial ("主" → "z"); any other character lower-cased, unchanged. */
export function pinyinInitial(ch: string): string {
  if (!/[一-鿿]/.test(ch)) return ch.toLowerCase();
  collator ??= new Intl.Collator("zh-Hans-CN-u-co-pinyin");
  for (let i = PINYIN_BOUNDS.length - 1; i >= 0; i--) {
    if (collator.compare(ch, PINYIN_BOUNDS[i]!) >= 0) return PINYIN_LETTERS[i]!;
  }
  return ch;
}
