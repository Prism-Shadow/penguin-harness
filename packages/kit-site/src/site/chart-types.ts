/** The chart gallery's types (/charts/<id>), shared by the gallery and the search menu. */
export const chartTypes: { id: string; label: { en: string; zh: string }; one: { en: string; zh: string } }[] = [
  { id: "area", label: { en: "Area charts", zh: "面积图" }, one: { en: "Area chart", zh: "面积图" } },
  { id: "bar", label: { en: "Bar charts", zh: "柱状图" }, one: { en: "Bar chart", zh: "柱状图" } },
  { id: "line", label: { en: "Line charts", zh: "折线图" }, one: { en: "Line chart", zh: "折线图" } },
  { id: "pie", label: { en: "Pie charts", zh: "饼图" }, one: { en: "Pie chart", zh: "饼图" } },
  { id: "radar", label: { en: "Radar charts", zh: "雷达图" }, one: { en: "Radar chart", zh: "雷达图" } },
  { id: "radial", label: { en: "Radial charts", zh: "径向图" }, one: { en: "Radial chart", zh: "径向图" } },
  { id: "scatter", label: { en: "Scatter charts", zh: "散点图" }, one: { en: "Scatter chart", zh: "散点图" } },
  { id: "sparkline", label: { en: "Sparklines", zh: "迷你图" }, one: { en: "Sparkline", zh: "迷你图" } },
  { id: "tooltip", label: { en: "Tooltips", zh: "工具提示" }, one: { en: "Tooltip", zh: "工具提示" } },
]
