Here is how $500 a month grows. Move the sliders to try your own numbers.

<State monthly={500} years={20} rate={4} />
<State total={monthly * 12 * ((pow(1 + rate / 100, years) - 1) / (rate / 100))} />

<Card title="Savings plan" source="Fidelity" asOf="2026-12-01">
  <Row>
    <Stat label="After {years} years" value={total} format="usd" digits={0} />
    <Stat label="You put in" value={monthly * 12 * years} format="usd" from={100000} />
  </Row>
  <Slider label="Monthly amount" bind="monthly" min={100} max={2000} step={50} format="usd" />
  <Slider label="Years" bind="years" min={1} max={40} />
  <Chart kind="area" title="Balance by year"
    x={range(1, years)}
    series={[{name: "Balance", values: range(1, years).map(y => monthly * 12 * ((pow(1 + rate / 100, y) - 1) / (rate / 100)))}]} />
  <Callout tone="warning" show={rate > 8}>
    A return above **8%** is not a savings account.
  </Callout>
</Card>

The estimate leaves out tax.
