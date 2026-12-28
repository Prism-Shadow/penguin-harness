# The cost trend chart's y axis never prints one figure on two ticks

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `library`
- **PR:** [#2190](https://github.com/Prism-Shadow/penguin-harness/pull/2190)

[中文版](2026-12-14-cost-chart-axis.zh.md)

In a range whose highest cost is below about $0.004, the cost trend chart's y axis read the same figure on neighbouring ticks (`<$0.001`, `$0.001`, `$0.002`, `$0.002`) under the three-decimal rule for amounts. The axis now has its own format: its decimals follow the tick step, so every tick reads a different figure (`$0`, `$0.0005`, `$0.0010`, `$0.0015`, `$0.0020`), and a tick below a tenth of a cent prints its figure instead of `<$0.001`. An axis whose step is at least 0.001 reads as before, and a range that cost nothing has a single `$0` tick instead of `$0` under four `<$0.001`. Every other amount, the chart's bubble included, keeps the three-decimal rule. The Cost Center and the company finance page share this chart.
