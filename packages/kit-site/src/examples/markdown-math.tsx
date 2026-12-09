import { Markdown } from "@prismshadow/penguin-kit"

const source = `The mean of $$n$$ samples is $$\\bar{x} = \\frac{1}{n}\\sum_{i=1}^{n} x_i$$, and the variance is

$$
s^2 = \\frac{1}{n-1}\\sum_{i=1}^{n} (x_i - \\bar{x})^2
$$

A lone dollar sign stays text: the run cost $4 and the retry $2.`

export function MarkdownMath() {
  return <Markdown className="w-full max-w-xl">{source}</Markdown>
}
