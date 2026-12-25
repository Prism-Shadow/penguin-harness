/** One machine at a moment: its readings, its disks as bars, its network as two lines. */
import { formatNumber, formatValue, resolveResources, resourcesTiles } from "@prismshadow/a2ui";
import type { A2uiResources } from "@prismshadow/a2ui";
import { CardContent, Progress, ProgressLabel, StatusIcon } from "@prismshadow/penguin-kit";
import { ReplyCard, useWords } from "./card";
import { Chart } from "./chart-card";
import { Readings } from "./metrics-card";

const BAR = { attention: "warning", danger: "destructive" } as const;
const MARK = { attention: "warning", danger: "error" } as const;

export function ResourcesCard({ spec }: { spec: A2uiResources }) {
  const words = useWords();
  const { lang } = words;
  const readings = resourcesTiles(spec, lang).map(({ key, metric }) => ({
    label: words[key],
    ...metric,
  }));
  const { disks } = resolveResources(spec);
  const { network } = spec;
  return (
    <ReplyCard
      kind="resources"
      label={spec.host ?? words.resources}
      title={spec.host}
      asOf={spec.asOf}
    >
      {readings.length > 0 && (
        <CardContent>
          <Readings items={readings} />
        </CardContent>
      )}
      {disks.length > 0 && (
        <CardContent className="flex flex-col gap-3">
          {disks.map((disk) => (
            <Progress
              key={disk.path}
              value={disk.share * 100}
              variant={disk.tone === undefined ? "default" : BAR[disk.tone]}
              className="gap-x-3 gap-y-1.5"
            >
              <ProgressLabel className="min-w-0 flex-1 wrap-anywhere">{disk.path}</ProgressLabel>
              <span className="flex items-center gap-1.5 text-muted-foreground tabular-nums">
                {disk.tone !== undefined && (
                  <StatusIcon
                    status={MARK[disk.tone]}
                    aria-label={disk.tone === "danger" ? words.tooHigh : words.ratherHigh}
                  />
                )}
                {`${formatNumber(disk.used, lang)} / ${formatValue(disk.total, disk.unit, lang)}`}
              </span>
            </Progress>
          ))}
        </CardContent>
      )}
      {network !== undefined && (
        <CardContent>
          <Chart
            height={150}
            spec={{
              type: "chart",
              kind: "line",
              yLabel: words.network,
              yUnit: network.unit,
              xLabel: words.lastReadings(network.rx.length),
              categories: network.rx.map(() => ""),
              series: [
                { label: words.received, values: network.rx },
                { label: words.sent, values: network.tx },
              ],
            }}
          />
        </CardContent>
      )}
    </ReplyCard>
  );
}
