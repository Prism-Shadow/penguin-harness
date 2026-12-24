/**
 * The weather at a place: now, large, with a line of facts, then the next hours and the coming days
 * as two strips of the same make: the time, its drawing, the temperature.
 */
import {
  CloudFogIcon,
  CloudDrizzleIcon,
  CloudHailIcon,
  CloudIcon,
  CloudLightningIcon,
  CloudMoonIcon,
  CloudRainIcon,
  CloudSnowIcon,
  CloudSunIcon,
  MoonIcon,
  SunIcon,
  WindIcon,
} from "kubai-icons-react";
import type { KubaiIconComponent } from "kubai-icons-react";
import { formatNumber, formatTemp, weekdayOf } from "@prismshadow/a2ui";
import type { A2uiWeather, A2uiWeatherCondition } from "@prismshadow/a2ui";
import {
  CardContent,
  ScrollArea,
  ScrollBar,
  Separator,
  Sparkline,
  StatUnit,
  StatValue,
} from "@prismshadow/penguin-kit";
import { ReplyCard, useWords } from "./card";
import { hourLabel, localDay } from "./time-format";
import { useNow } from "./use-now";

const SUN = "var(--kind-2)";
const RAIN = "var(--kind-1)";
const GREY = "var(--muted-foreground)";

const DRAWING: Readonly<Record<A2uiWeatherCondition, readonly [KubaiIconComponent, string]>> = {
  clear: [SunIcon, SUN],
  "partly-cloudy": [CloudSunIcon, SUN],
  cloudy: [CloudIcon, GREY],
  fog: [CloudFogIcon, GREY],
  drizzle: [CloudDrizzleIcon, RAIN],
  rain: [CloudRainIcon, RAIN],
  "heavy-rain": [CloudRainIcon, RAIN],
  thunder: [CloudLightningIcon, SUN],
  snow: [CloudSnowIcon, RAIN],
  sleet: [CloudHailIcon, RAIN],
  wind: [WindIcon, GREY],
};

const NIGHT: Partial<typeof DRAWING> = {
  clear: [MoonIcon, "var(--kind-4)"],
  "partly-cloudy": [CloudMoonIcon, "var(--kind-4)"],
};

function Sky({
  condition,
  night,
  size,
}: {
  condition: A2uiWeatherCondition;
  night?: boolean;
  size: number;
}) {
  const [Icon, color] = (night === true ? NIGHT[condition] : undefined) ?? DRAWING[condition];
  return <Icon size={size} color={color} className="shrink-0" />;
}

interface Column {
  key: string;
  time: string;
  condition: A2uiWeatherCondition | undefined;
  night?: boolean;
  temp: string;
  low?: string;
  rain: number | undefined;
}

/**
 * A strip of moments in equal columns; more than fit scroll sideways. `course` draws the figures
 * as a line over them, each point above the middle of its column; a screen reader has the figures.
 */
function Strip({
  label,
  columns,
  course,
}: {
  label: string;
  columns: readonly Column[];
  course?: readonly number[];
}) {
  const words = useWords();
  const rains = columns.some((column) => column.rain !== undefined);
  return (
    <CardContent>
      <Separator />
      <ScrollArea className="group/strip pt-3">
        {/* Room for the bar under the figures, only when there is one. */}
        <div className="min-w-max group-data-has-overflow-x/strip:pb-4">
          {/* The line asks for no width of its own: the columns say how wide the strip is. */}
          {course !== undefined && course.length > 1 && (
            <div
              className="w-0 min-w-full pb-2"
              style={{ paddingInline: `${50 / columns.length}%` }}
            >
              <Sparkline values={course} label={label} aria-hidden className="h-8" />
            </div>
          )}
          <ul aria-label={label} className="flex text-xs">
            {columns.map((column) => (
              <li
                key={column.key}
                className="relative flex min-w-12 flex-1 flex-col items-center gap-1 tabular-nums"
              >
                <span className="text-muted-foreground">{column.time}</span>
                {column.condition !== undefined && (
                  <>
                    <Sky condition={column.condition} night={column.night} size={20} />
                    <span className="sr-only">{words.conditions[column.condition]}</span>
                  </>
                )}
                <span className="text-sm">{column.temp}</span>
                {column.low !== undefined && (
                  <span className="text-muted-foreground">{column.low}</span>
                )}
                {rains && (
                  <span className="text-muted-foreground">
                    {column.rain !== undefined && column.rain > 0 && (
                      <>
                        <span className="sr-only">{words.precipitation} </span>
                        {column.rain}%
                      </>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    </CardContent>
  );
}

export function WeatherCard({ spec }: { spec: A2uiWeather }) {
  const words = useWords();
  const { lang } = words;
  const today = localDay(useNow(false));
  const temp = (t: number) => formatTemp(t, spec.unit, false, lang);
  const condition = words.conditions[spec.condition];
  const range = [spec.high, spec.low].flatMap((t) => (t === undefined ? [] : [temp(t)]));
  const facts = [
    [
      spec.high === undefined ? words.low : spec.low === undefined ? words.high : words.highLow,
      range.join(" / "),
    ],
    [words.feelsLike, spec.feelsLike === undefined ? "" : temp(spec.feelsLike)],
    [words.humidity, spec.humidity === undefined ? "" : `${formatNumber(spec.humidity, lang)}%`],
    [
      words.wind,
      spec.windSpeed === undefined
        ? ""
        : `${spec.windDirection ?? ""} ${formatNumber(spec.windSpeed, lang)} ${spec.windUnit ?? "km/h"}`.trim(),
    ],
  ].filter(([, value]) => value !== "");
  return (
    <ReplyCard
      kind="weather"
      label={`${spec.place}, ${condition}, ${formatTemp(spec.temp, spec.unit, true, lang)}`}
      title={spec.place}
      asOf={spec.asOf}
    >
      <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Sky condition={spec.condition} night={spec.night} size={40} />
        <StatValue>
          {temp(spec.temp)}
          <StatUnit>{spec.unit ?? "C"}</StatUnit>
        </StatValue>
        <div className="min-w-0 flex-1 basis-40 leading-5">
          <div>{condition}</div>
          {spec.summary !== undefined && (
            <div className="text-xs text-muted-foreground">{spec.summary}</div>
          )}
        </div>
        {facts.length > 0 && (
          <dl className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
            {facts.map(([name, value]) => (
              <div key={name}>
                <dt className="text-muted-foreground">{name}</dt>
                <dd className="tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
      {spec.hourly !== undefined && (
        <Strip
          label={words.hourly}
          course={spec.hourly.map((hour) => hour.temp)}
          columns={spec.hourly.map((hour, i) => ({
            key: `${i}`,
            time: hourLabel(hour.time),
            condition: hour.condition,
            night: hour.night,
            temp: temp(hour.temp),
            rain: hour.precip,
          }))}
        />
      )}
      {spec.daily !== undefined && (
        <Strip
          label={words.daily}
          columns={spec.daily.map((day) => ({
            key: day.date,
            time: day.date.slice(0, 10) === today ? words.today : weekdayOf(day.date, lang),
            condition: day.condition,
            temp: temp(day.high),
            low: temp(day.low),
            rain: day.precip,
          }))}
        />
      )}
      {spec.source !== undefined && (
        <CardContent className="text-xs text-muted-foreground">
          {words.source(spec.source)}
        </CardContent>
      )}
    </ReplyCard>
  );
}
