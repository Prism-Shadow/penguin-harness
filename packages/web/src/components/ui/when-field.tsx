/**
 * When a task or an event runs: how often, at what time, and the next run in words. One field for
 * every form that asks it (a scheduled task's, the company calendar's), so the question and the
 * words are the same everywhere. What a choice means for the stored value is lib/schedule-when.ts.
 */
import { useId, useState } from "react";
import {
  DatePicker,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  NumberInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  ToggleGroup,
  ToggleGroupItem,
} from "@prismshadow/penguin-kit";
import { useLocale } from "../../state/locale";
import { S } from "../../lib/strings";
import {
  REPEATS,
  WEEK_DAYS,
  daysOfWeek,
  describeInstant,
  nextRun,
  repeatOf,
  weekdayName,
  weeklyDaysFrom,
  whenProblem,
  withRepeat,
  type Repeat,
  type ScheduleDay,
  type When,
} from "../../lib/schedule-when";
import { localYmd } from "../../lib/format";

const UNITS = ["m", "h", "d"] as const;
type Unit = (typeof UNITS)[number];

export interface WhenFieldProps {
  value: When;
  onValueChange: (value: When) => void;
  /**
   * Whether the server that keeps the value knows days of the week (`SchedulesResponse.knowsDays`).
   * An older one would run such a task every day, so there the field offers one day a week only.
   */
  daysKnown: boolean;
  /** Whether to say what is wrong: after the form's first submit. */
  checked?: boolean;
  /**
   * Shows the first day of a repeat to choose, as a calendar does, where the day is what was
   * pressed. Without it a repeat starts at its next run.
   */
  chooseStart?: boolean;
  /** Behind a "?" after the label. */
  info?: string;
}

export function WhenField({
  value,
  onValueChange,
  daysKnown,
  checked = false,
  chooseStart = false,
  info,
}: WhenFieldProps) {
  const { locale } = useLocale();
  const uid = useId();
  // The choice made here, not read back from the value: Monday to Friday pressed one by one stay
  // days of the week, and their buttons stay under the pointer.
  const [repeat, setRepeat] = useState<Repeat>(() => repeatOf(value));
  const words = S.schedule.when;
  const repeats = REPEATS.filter((r) => r !== "workdays" || daysKnown || repeat === r);
  const now = new Date();
  const problem = checked ? whenProblem(value, now) : undefined;
  const change = (next: Partial<Parameters<typeof withRepeat>[1]>) =>
    onValueChange(
      withRepeat(
        value,
        { repeat, ...(chooseStart ? { from: value.startAt.slice(0, 10) } : {}), ...next },
        now,
      ),
    );
  const unit = (UNITS.find((u) => value.period.endsWith(u)) ?? "h") satisfies Unit;
  const count =
    value.period === unit || value.period === "" ? null : Number(value.period.slice(0, -1));
  const setPeriod = (n: number | null, u: Unit) =>
    onValueChange({ ...value, period: `${n ?? ""}${u}` });
  const next = nextRun(value, now);
  // An unreadable start or interval has no next run to speak of, also before Save asks for it.
  const wrong =
    problem !== undefined || ["start", "period"].includes(whenProblem(value, now) ?? "");
  const errorId = `${uid}-error`;
  const invalid = (...of: (typeof problem)[]) =>
    problem !== undefined && of.includes(problem)
      ? { "aria-invalid": true, "aria-describedby": errorId }
      : {};

  return (
    <>
      <Field data-invalid={(problem !== undefined && problem !== "end") || undefined}>
        <FieldLabel htmlFor={uid} info={info}>
          {words.label}
        </FieldLabel>
        {/* A narrow form has no room for the repeat and what belongs to it on one line. */}
        <div className="grid grid-cols-1 gap-2 @sm/field-group:grid-cols-2">
          <Select
            items={repeats.map((r) => ({ value: r, label: words.repeats[r] }))}
            value={repeat}
            onValueChange={(chosen) => {
              if (chosen === null) return;
              setRepeat(chosen);
              change({
                repeat: chosen,
                ...(chosen === "weekly" ? { days: weeklyDaysFrom(value, now) } : {}),
              });
            }}
          >
            <SelectTrigger id={uid} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {repeats.map((r) => (
                <SelectItem key={r} value={r}>
                  {words.repeats[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {repeat === "once" ? (
            <DatePicker
              mode="datetime"
              required
              aria-label={words.at}
              min={localYmd(now)}
              value={value.startAt}
              onValueChange={(startAt) => onValueChange({ ...value, startAt })}
              {...invalid("start", "past")}
            />
          ) : repeat === "every" ? (
            <div className="grid grid-cols-2 gap-2">
              <NumberInput
                aria-label={words.count}
                min={unit === "m" ? 5 : 1}
                value={count}
                onValueChange={(n) => setPeriod(n, unit)}
                {...invalid("period")}
              />
              <Select
                items={UNITS.map((u) => ({ value: u, label: words.units[u] }))}
                value={unit}
                onValueChange={(u) => {
                  if (u !== null) setPeriod(u === "m" ? Math.max(count ?? 30, 5) : count, u);
                }}
              >
                <SelectTrigger aria-label={words.unit} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {UNITS.map((u) => (
                    <SelectItem key={u} value={u}>
                      {words.units[u]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <DatePicker
              mode="time"
              required
              aria-label={words.time}
              value={value.startAt.slice(11)}
              onValueChange={(time) => change({ time })}
              {...invalid("start")}
            />
          )}
        </div>
        {repeat === "weekly" && (
          <ToggleGroup
            multiple={daysKnown}
            variant="solid"
            spacing={1}
            className="flex-wrap"
            aria-label={words.days}
            value={daysOfWeek(value)}
            // The last day stays pressed: a week without a day has no next run.
            onValueChange={(days) => {
              if (days.length > 0) change({ days: days as ScheduleDay[] });
            }}
          >
            {WEEK_DAYS.map((day) => (
              <ToggleGroupItem key={day} value={day} aria-label={weekdayName(day, locale)}>
                {weekdayName(day, locale, "narrow")}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        {/* While a field is wrong, only its error is said. */}
        {!wrong && (
          <FieldDescription aria-live="polite">
            {next === null
              ? words.noNext
              : S.schedule.human.next(describeInstant(next.toISOString(), locale, now))}
          </FieldDescription>
        )}
        {problem !== undefined && problem !== "end" && (
          <FieldError id={errorId}>{words.problems[problem]}</FieldError>
        )}
      </Field>
      {repeat !== "once" && (
        // Below each other where the form is narrow. The column is as wide as a date with its time,
        // which at the largest text on a phone needs a hair more than the form has; its time is
        // never cut.
        <div className="grid gap-x-2 gap-y-4 @sm/field-group:grid-cols-2">
          {repeat === "every" ? (
            <Field>
              <FieldLabel htmlFor={`${uid}-from`}>{words.first}</FieldLabel>
              <DatePicker
                mode="datetime"
                id={`${uid}-from`}
                required
                value={value.startAt}
                onValueChange={(startAt) => onValueChange({ ...value, startAt })}
                {...invalid("start")}
              />
            </Field>
          ) : (
            chooseStart && (
              <Field>
                <FieldLabel htmlFor={`${uid}-from`}>{words.from}</FieldLabel>
                <DatePicker
                  id={`${uid}-from`}
                  required
                  min={localYmd(now)}
                  value={value.startAt.slice(0, 10)}
                  onValueChange={(from) => change({ from })}
                />
              </Field>
            )
          )}
          <Field data-invalid={problem === "end" || undefined}>
            <FieldLabel htmlFor={`${uid}-until`} optional>
              {words.until}
            </FieldLabel>
            <DatePicker
              id={`${uid}-until`}
              min={value.startAt.slice(0, 10)}
              placeholder={words.untilNone}
              value={value.endAt.slice(0, 10)}
              // The whole of that day, its last run included.
              onValueChange={(day) =>
                onValueChange({ ...value, endAt: day === "" ? "" : `${day}T23:59` })
              }
              {...invalid("end")}
            />
            {problem === "end" && <FieldError id={errorId}>{words.problems.end}</FieldError>}
          </Field>
        </div>
      )}
    </>
  );
}
