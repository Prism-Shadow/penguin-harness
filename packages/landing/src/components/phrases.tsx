/**
 * A title whose lines break between phrases in every browser. A Chinese phrase ends at its
 * punctuation, or at a zero-width space written into the text; each is a box of its own, so no
 * mark can start a line and no word is cut. Other languages break at their spaces as they are.
 */
const PHRASE = /[^：，、。；？！\u200b]+[：，、。；？！]*/g;

export function Phrases({ children: text }: { children: string }) {
  const phrases = /[\u3400-\u9fff]/.test(text) ? (text.match(PHRASE) ?? [text]) : [text];
  if (phrases.length === 1) return phrases[0];
  return phrases.map((phrase) => (
    <span key={phrase} className="inline-block">
      {phrase}
    </span>
  ));
}
