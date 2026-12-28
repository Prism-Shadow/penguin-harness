---
name: floe
description: Native UI in a reply - figures, charts, comparisons, steps, timelines, choices, forms, sliders - as tags in Markdown. Read this before you answer when the answer has several numbers (money, statistics, test results, before and after), a calculation the user may vary, options to compare or choose from, a plan or schedule, a how-to with steps, a list of dates, or questions back to the user, and when the user asks for a small tool such as a calculator, converter, splitter or checker (a block is that tool; no app or files to build). Skip it for one fact, an explanation, a rewrite or code. If a2ui is installed too, use floe.
version: 2026.12.22.1
---

# Floe: UI in a reply

## Before you start

If the user only invoked this skill, ask what the reply should show.

## A reply

Write the reply in Markdown. Where a block says it better, start a line with a tag. The app draws it in its own style; a terminal shows it as text.

```
Three nights fit your budget.

<State nights={3} />
<Card title="Hotel, Kyoto" source="Booking.com" asOf="2026-12-20">
  <Row>
    <Stat label="Per night" value={180} format="usd" />
    <Stat label="Total" value={nights * 180} format="usd" />
  </Row>
  <Slider label="Nights" bind="nights" min={1} max={10} />
  <Callout tone="warning" show={nights > 5}>Over your $1,000 budget.</Callout>
</Card>

I would book the first two nights now.
```

## When

- A block must save the reader work: several figures, a trend, options to compare or pick, steps to follow, inputs to play with. One fact, an opinion, comfort, an explanation, code: prose, no block.
- Say the answer in a sentence first. One or two blocks are enough; do not repeat in prose what a block shows. A plain table stays a Markdown table.
- Let the block compute: `value={nights * 180}` beats a number you worked out, and a slider can change it.
- Never invent a figure to fill a block. Put `source` and `asOf` on figures you looked up; say so when a figure is your estimate.
- Text in tags is in the user's language. Tag and attribute names stay English.

## Components

Layout. They hold Markdown and other tags, and need a closing tag.
- `<Card title subtitle tone>` one topic. `<Row>` side by side. `<Grid columns={2}>`. `<Stack>`.
- `<Tabs><Tab label="…">…</Tab></Tabs>` `<Details title="…">` for what few will need.

Showing. Tags without content end with `/>`.
- `<Stat label value from note format unit better />` one figure. `from` is the value before: the change is shown. `better="down"` when lower is good (cost, errors, time). Write the figure in full (369000, not 369 for thousands); a range is text, `value="3 to 5"`.
- `<Chart kind="line" title x={["Jan","Feb"]} series={[{name: "Sales", values: [120, 150]}]} format unit />` kind: line, bar, area, scatter (x is numbers), donut (one series). Values in the order of x, null for a gap; a series may end early, for a record next to a forecast.
- `<Steps><Step title="…" status="done">…</Step></Steps>` status (done, now, todo) only for progress, not for instructions.
- `<Timeline><Event time="09:00" title="…">…</Event></Timeline>`
- `<Callout tone title>…</Callout>` `<Progress label value max />` `<Badge tone>Beta</Badge>`

Asking. The reader changes a value; every expression that uses it follows.
- `<Slider label bind="nights" min max step />` `<Select label bind options={["A","B"]} />` `<Choice label bind options multiple />` `<Toggle label bind />` `<Input label bind type="number" />` type: text, number, date, time.
- To ask one question: `<Choice send label="Which one?" options={["A", "B"]} />`, last in the reply. The pick goes into the message box; the user sends it.
- To ask several: controls inside `<Form title submit="Continue">`. Do not add a Button to a Form.
- `<Button send="text for the message box">Label</Button>` `<Button set={{nights: 3}}>Reset</Button>`

Everywhere: `tone` is neutral, info, success, warning, danger. `format` is number, compact, percent (12 is 12%), ratio (0.12 is 12%; use it for a rate you calculate with), or a currency such as usd, cny. `source`, `href`, `asOf` go on Card, Stat, Chart. `show={condition}` shows a block only sometimes.

## Values

- `name="text"` or `name={expression}`. Lists and objects go in braces: `options={["A", "B"]}`.
- An expression computes a value: numbers, text, state names, `+ - * / %`, `== != < > && || !`, `a ? b : c`, `list[0]`, `obj.key`, and round, min, max, sum, avg, abs, pow, sqrt, floor, ceil, length, join, format, range(1, 12) (1 to 12, both included), map(list, x => x * 2), filter(list, x => x > 2).
- `<State a={1} />` declares a value; `<State total={a * 2} />` follows it. A control's `bind` declares its own.
- `{total}` works in the text inside a block, not in the Markdown around it.
- It is not React: no other tags or HTML inside blocks, no style, no onClick, no hooks, no loops over tags. Never put the reply's tags in a code fence.

## A chart that follows a slider

```
<Card title="Savings">
  <Slider label="A month" bind="monthly" min={100} max={1000} step={50} value={300} format="usd" />
  <Chart kind="area" x={range(1, 10)} xLabel="Year" format="usd"
    series={[{name: "Saved", values: map(range(1, 10), y => monthly * 12 * y)}]} />
</Card>
```
