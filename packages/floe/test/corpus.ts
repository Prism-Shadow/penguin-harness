/** Replies of every shape the parser meets, well written and not. */
export const REPLIES: Readonly<Record<string, string>> = {
  prose:
    "Plain prose with **bold**, `<Card>` in code,\nand a <Card> in a sentence.\n\n- a list\n- of two\n",
  budget: `Here is the trip:

<State nights={3} rate="180" />
<Card title="Hotel budget" subtitle="Two people">
  <Slider label="Nights" bind="nights" min={1} max={10} />
  <Stat label="Total" value={nights * rate} format="usd" from={400} source="hotel site" asOf="2026-12-22" />

  That is **{nights} nights**, or {format(nights * rate / 2, "usd")} each.
</Card>

Tell me when to book.
`,
  nested: `<Tabs>
  <Tab label="Train">
    <Grid cols={2}>
      <Card title="Out"><Timeline><Event at="08:05" title="Leave">Platform 3</Event><Event at="11:40" title="Arrive" /></Timeline></Card>
      <Card title="Back">
        1. Walk to the station
           - bring the ticket
        2. Board

        \`\`\`sh
        # not a tag: <Card title="x">
        echo "{nights}"
        \`\`\`
      </Card>
    </Grid>
  </Tab>
  <Tab label="Bus">
    | Leg | Price |
    | --- | --- |
    | Out | <Badge tone="success">$20</Badge> |
  </Tab>
</Tabs>
`,
  chart: `<Chart kind="bar" title="Sales" x={["Q1", "Q2", "Q3"]} series={[
  {name: "2025", values: [12, 15.5, 9], unit: "k"},
  {name: '2026', values: [14, null, -1.5e1]},
]} yMin={-20} />`,
  form: `Two questions:

<Form title="Trip" submit="Plan it">
<Choice label="Pace" options={["Slow", {value: "fast", label: "Fast", note: "more walking"}]} required />
<Input label="Must see" type="long" placeholder="A museum…" />
<Toggle label="Step-free" value />
<Button set={{pace: 'Slow'}}>Reset {1 + 1}</Button>
</Form>`,
  evolution: `<Evolution
  phase="done"
  outcome="improved"
  agent={{from: 4, to: 5}}
  versions={["V1", "V2"]}
  scores={[
    {name: "Total", values: [60, 100], max: 100, total: true},
    {name: "Amount owed", values: [0, 40], max: 40}
  ]}
  causes={["Used the {statewide} floor", "Rounded \\"early\\""]}
  check={{name: "Beijing engineer", from: 60, to: 80, max: 100}}
  lesson={{kind: "skill", name: "settlement", summary: "Check local floors"}}
/>
<Button send="The standard missed: ">Correct the standard</Button>
`,
  sloppy: `<Card title="Lost quote>
  Text

</Card>
</Row>
<Steps>
<Step title="One" status=done>first
<Step title="Two" onClick={() => go()}>second { a, b } and \\frac{1}{2}
</Steps>
<Stat label="A" value={1}></Stat><Stat label="B" value="2">
<Unknown thing="x">stays</Unknown>
<Callout tone='tip'>Never closed, with \`a {b}\` and a lone \` tick {/* note */} and {broken
`,
  chinese: `今天的安排：

<Card title="一日游">
  <Steps>
    <Step title="上午" state="done">故宫，约 {2 + 1} 小时</Step>
    <Step title="下午">**颐和园**：门票 ¥{30 * 2}</Step>
  </Steps>
  <Progress label="预算" value={63} />
</Card>
祝你玩得开心。`,
  fences:
    "~~~\n<Card>\n~~~\n<Card>\n```js\nconst a = {b: 1};\n``` \nafter {1}\n</Card>\n    <Card>\n",
  braces: "<Card>\n{`Total ${`${1}`} } done`} {{a: 1}.a} {[1, 2][1]} \\{kept\\} x^{2}\n</Card>",
};
