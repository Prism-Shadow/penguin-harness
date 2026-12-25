/** The two live cards: the time in one to four places, and the time left until a moment. */
import { useEffect, useState } from "react";
import { countdownParts, parseA2uiInstant } from "@prismshadow/a2ui";
import type { A2uiClock, A2uiClockZone, A2uiCountdown } from "@prismshadow/a2ui";
import {
  CardContent,
  ClockFace,
  Stat,
  StatDescription,
  StatGroup,
  StatLabel,
  StatUnit,
  StatValue,
} from "@prismshadow/penguin-kit";
import { ReplyCard, useWords } from "./card";
import { localMinute, offsetLabel, timeParts, zoneCity } from "./time-format";
import { useTick } from "./use-now";

function Zone({ zone, spec, name }: { zone: A2uiClockZone; spec: A2uiClock; name: string }) {
  const words = useWords();
  const { lang } = words;
  const now = useTick();
  const parts = timeParts(now, zone.zone, spec.hourCycle ?? "auto", lang, spec.seconds === true);
  const style = spec.style ?? "digital";
  const spoken = [parts.time, parts.dayPeriod];
  const facts = [
    spec.date === false ? "" : `${parts.weekday} ${parts.date}`,
    offsetLabel(parts.offsetHours),
  ];
  return (
    <div className="flex min-w-0 items-start gap-3">
      {style !== "digital" && (
        <ClockFace
          hour={parts.hour}
          minute={parts.minute}
          second={spec.seconds === true ? parts.second : undefined}
          label={(lang === "zh" ? spoken.reverse() : spoken).filter(Boolean).join(" ")}
        />
      )}
      <Stat className="flex-1">
        <StatLabel>{name}</StatLabel>
        {style !== "analog" && (
          <StatValue>
            {lang === "zh" && parts.dayPeriod !== undefined && (
              <StatUnit>{parts.dayPeriod}</StatUnit>
            )}
            <time dateTime={parts.iso}>{parts.time}</time>
            {lang !== "zh" && parts.dayPeriod !== undefined && (
              <StatUnit>{parts.dayPeriod}</StatUnit>
            )}
          </StatValue>
        )}
        <StatDescription className="flex flex-wrap gap-x-2 text-xs">
          {facts.map((fact) => fact !== "" && <span key={fact}>{fact}</span>)}
        </StatDescription>
      </Stat>
    </div>
  );
}

export function ClockCard({ spec }: { spec: A2uiClock }) {
  const words = useWords();
  const zones = spec.zones ?? [{ zone: "local" }];
  const nameOf = (zone: A2uiClockZone) =>
    zone.label ?? (zone.zone === "local" ? words.localTime : zoneCity(zone.zone));
  return (
    <ReplyCard kind="clock" label={spec.title ?? words.clock} title={spec.title}>
      <CardContent>
        <StatGroup columns={zones.length > 1 ? (zones.length as 2 | 3 | 4) : undefined}>
          {zones.map((zone) => (
            <Zone key={zone.zone} zone={zone} spec={spec} name={nameOf(zone)} />
          ))}
        </StatGroup>
      </CardContent>
    </ReplyCard>
  );
}

/** The longest delay a timer takes; a longer wait is armed again in steps. */
const LONGEST_TIMER = 2 ** 31 - 1;

/** Whether the moment has passed: one render then, also while the card is off screen. */
function usePassed(at: number): boolean {
  const [passed, setPassed] = useState(() => Date.now() >= at);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      const left = at - Date.now();
      setPassed(left <= 0);
      if (left > 0) timer = setTimeout(arm, Math.min(left + 5, LONGEST_TIMER));
    };
    arm();
    return () => clearTimeout(timer);
  }, [at]);
  return passed;
}

function TimeLeft({ target }: { target: Date }) {
  const words = useWords();
  const left = countdownParts(target, new Date(useTick()));
  const pad = (n: number) => String(n).padStart(2, "0");
  const parts =
    left.days > 0
      ? [
          [String(left.days), words.unitDays],
          [pad(left.hours), words.unitHours],
          [pad(left.minutes), words.unitMinutes],
        ]
      : [
          [pad(left.hours), words.unitHours],
          [pad(left.minutes), words.unitMinutes],
          [pad(left.seconds), words.unitSeconds],
        ];
  return parts.map(([figure, unit]) => (
    <span key={unit} className="inline-flex items-baseline gap-1">
      {figure}
      <StatUnit>{unit}</StatUnit>
    </span>
  ));
}

export function CountdownCard({ spec }: { spec: A2uiCountdown }) {
  const words = useWords();
  const target = parseA2uiInstant(spec.to);
  const passed = usePassed(target?.getTime() ?? 0);
  // The grammar admits only a moment that parses; anything else shows the block's source.
  if (target === null) throw new Error(`countdown: "${spec.to}" is not a date-time`);
  const done = spec.doneLabel ?? words.countdownDone;
  return (
    <ReplyCard kind="countdown" label={passed ? `${spec.label}, ${done}` : spec.label}>
      <CardContent>
        <Stat>
          <StatLabel>{spec.label}</StatLabel>
          <StatValue className="gap-x-3">{passed ? done : <TimeLeft target={target} />}</StatValue>
          {spec.showTarget !== false && (
            <StatDescription className="text-xs tabular-nums">
              <time dateTime={target.toISOString()}>{localMinute(target.getTime())}</time>
            </StatDescription>
          )}
        </Stat>
      </CardContent>
    </ReplyCard>
  );
}
