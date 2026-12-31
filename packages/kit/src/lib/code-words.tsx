/**
 * The words of a code span that flows (`data-wrap`), each in its own part so it moves whole and
 * never splits at a hyphen; the spaces between stay text, so a copy reads as typed.
 */
export function codeWords(text: string) {
  return text.split(/(\s+)/).map((part, i) =>
    part === "" ? null : /^\s+$/.test(part) ? part : (
      <span key={i} data-code-word="">
        {part}
      </span>
    )
  )
}
