import type { UsageAgentSeries, UsageSeriesPoint } from "@prismshadow/penguin-server/api";

/**
 * What the range holds beyond its Agents: tool requests from a plugin's own page, which no
 * conversation asked for. Null without any. The server has no series for them, so they are what the
 * Agents leave of the whole; Tokens count chat turns only, and those are all an Agent's.
 */
export function outsideConversations(
  series: readonly UsageSeriesPoint[],
  agents: readonly UsageAgentSeries[],
): Omit<UsageAgentSeries, "agentId"> | null {
  const left = (whole: (p: UsageSeriesPoint) => number, own: (a: UsageAgentSeries) => number[]) =>
    series.map((p, i) => whole(p) - agents.reduce((sum, a) => sum + (own(a)[i] ?? 0), 0));
  const requests = left(
    (p) => p.requests,
    (a) => a.requests,
  );
  if (!requests.some((n) => n > 0)) return null;
  const cost = series.map((p, i) => {
    const own = agents.reduce((sum, a) => sum + (a.cost[i] ?? 0), 0);
    const rest = (p.cost ?? 0) - own;
    // Sums of the same prices in another order: less than this is no amount.
    return rest > 1e-9 ? rest : null;
  });
  return {
    requests,
    completed: left(
      (p) => p.completed,
      (a) => a.completed,
    ),
    denominator: left(
      (p) => p.denominator,
      (a) => a.denominator,
    ),
    tokens: series.map(() => 0),
    cost,
    hasUncosted: cost.some((c, i) => c === null && requests[i]! > 0),
  };
}
