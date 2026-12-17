import { Markdown } from "@prismshadow/penguin-kit"

import { tokenRefresh } from "../blocks/demo-data"

const math = `The mean of $$n$$ samples is $$\\bar{x} = \\frac{1}{n}\\sum_{i=1}^{n} x_i$$, and the variance is

$$
s^2 = \\frac{1}{n-1}\\sum_{i=1}^{n} (x_i - \\bar{x})^2
$$`

// The token-refresh run's cost and limit, from demo-data.
const { spent, limit } = tokenRefresh.cost
const dollars = `A lone dollar sign stays text: the run cost $${spent} of its $${limit} limit.`

const source = [math, dollars].join("\n\n")

export function MarkdownMath() {
  return <Markdown className="w-full max-w-xl">{source}</Markdown>
}
