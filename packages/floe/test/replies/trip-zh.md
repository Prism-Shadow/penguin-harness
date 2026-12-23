周六去千岛湖，一天够用。

<Timeline title="一日安排">
  <Event time="08:00" title="从杭州出发">走 `G60` 高速，约 2 小时。</Event>
  <Event time="10:30" title="中心湖区">
    先坐船看梅峰岛。

    - 船票 130 元
    - 每 30 分钟一班

  </Event>
</Timeline>

| 项目 | 花费 |
| ---- | ---- |
| 船票 | 130  |

<Form title="确认安排" submit="就这样定">
  <Choice label="出行方式" bind="mode" options={["自驾", "高铁"]} required />
  <Input label="人数" bind="people" type="number" value={2} unit="人" />
  <Toggle label="需要午餐" bind="lunch" value />
</Form>

```tsx
<Card title="this is code">
```
