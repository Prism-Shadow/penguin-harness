/** The dialog that creates and edits one event of the organization's calendar. */
import { useId, useState } from "react";

import type { DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import type {
  OrgCalendarItem,
  OrgChartResponse,
} from "@prismshadow/penguin-library-organization/types";
import type { OrgCalendarOutcome } from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertDescription,
  Button,
  DatePicker,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Link,
  NumberInput,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon, TriangleAlertIcon } from "lucide-react";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import { S, formatDateTime } from "@prismshadow/penguin-web/internal";

import { parsePeriodMs } from "./calendar-geom";
import { EmployeeAvatar } from "./employee-avatar";

/** What the dialog edits. */
export interface EventDraft {
  /** Editing an existing event (its file is fixed): agentId + name; null when creating. */
  editing: { agentId: string; name: string } | null;
  agentId: string;
  /** The stored event's file name; empty when creating. */
  name: string;
  title: string;
  prompt: string;
  enabled: boolean;
  startAt: string;
  endAt: string;
  period: string;
}

/**
 * A recorded outcome's ink, in the status colours: a run that fired is a success, a missed or
 * failed one destructive, a queued or paused one quiet. Never an employee's colour: the face
 * beside it already says whose run it was.
 */
export const OUTCOME_INK: Record<OrgCalendarOutcome, string> = {
  fired: "text-success",
  queued: "text-muted-foreground",
  paused: "text-muted-foreground",
  missed: "text-destructive",
  error: "text-destructive",
};

/** The shortest period the scheduler runs (the period hint says 5m). */
const MIN_PERIOD_MS = 5 * 60_000;

interface EventErrors {
  agentId?: string;
  title?: string;
  prompt?: string;
  startAt?: string;
  period?: string;
}

/** What is wrong with an event's draft, field by field, each with its fix; empty when it can be saved. */
function eventErrors(draft: EventDraft): EventErrors {
  const words = S.company.calendar;
  const out: EventErrors = {};
  if (draft.agentId === "") out.agentId = words.errEmployee;
  if (draft.title.trim() === "") out.title = words.errTitle;
  if (draft.prompt.trim() === "") out.prompt = words.errPrompt;
  if (draft.startAt === "") out.startAt = words.errStart;
  const period = draft.period.trim();
  if (period !== "") {
    const ms = parsePeriodMs(period);
    if (ms === null || ms < MIN_PERIOD_MS) out.period = words.errPeriod;
  }
  return out;
}

/** The repeats offered by name, and the way to any other one. */
const REPEATS = ["", "1h", "1d", "7d"] as const;
const CUSTOM = "custom";
const PERIOD_UNITS = ["m", "h", "d"] as const;

/** How often an event runs: once, one of the usual repeats, or every so many minutes, hours or days. */
function RepeatField({
  id,
  value,
  error,
  errorId,
  onChange,
}: {
  id: string;
  /** The stored form: `30m`, `12h`, `7d`, or empty for once. */
  value: string;
  error: string | undefined;
  errorId: string | undefined;
  onChange: (period: string) => void;
}) {
  const words = S.company.calendar;
  const [custom, setCustom] = useState(() => !(REPEATS as readonly string[]).includes(value));
  const [, count = "", unit = "h"] = /^(\d*)([mhd])$/.exec(value) ?? [];
  const choices = [
    { value: "", label: words.repeats.once },
    { value: "1h", label: words.repeats.hourly },
    { value: "1d", label: words.repeats.daily },
    { value: "7d", label: words.repeats.weekly },
    { value: CUSTOM, label: words.repeats.custom },
  ];
  const unitItems = PERIOD_UNITS.map((u) => ({ value: u, label: words.periodUnits[u] }));
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={custom ? undefined : id}>{words.period}</FieldLabel>
      <Select
        items={choices}
        value={custom ? CUSTOM : value}
        onValueChange={(next) => {
          setCustom(next === CUSTOM);
          onChange(next === CUSTOM ? value || "2d" : String(next ?? ""));
        }}
      >
        <SelectTrigger {...(custom ? {} : { id })} className="w-full" aria-label={words.period}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {choices.map((choice) => (
            <SelectItem key={choice.value} value={choice.value}>
              {choice.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {custom && (
        <div className="flex gap-2">
          <NumberInput
            value={count === "" ? null : Number(count)}
            min={1}
            className="flex-1"
            onValueChange={(next) => onChange(`${next ?? ""}${unit}`)}
          >
            <NumberInputGroup>
              <NumberInputDecrement />
              <NumberInputInput
                id={id}
                aria-label={words.every}
                aria-invalid={error ? true : undefined}
                aria-describedby={errorId}
              />
              <NumberInputIncrement />
            </NumberInputGroup>
          </NumberInput>
          <Select
            items={unitItems}
            value={unit}
            onValueChange={(next) => onChange(`${count}${next ?? unit}`)}
          >
            <SelectTrigger className="w-28" aria-label={words.periodUnit}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {unitItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </Field>
  );
}

/**
 * The event dialog, mounted once per opening: its fields are a draft of the event it opened on (a
 * blank one at the clicked time, or the stored event). The name leads and is the one thing to
 * invent; the event's file is named after it (eventFileName). Save — Create for a new event — is
 * always pressable (the kit's Forms pattern): it checks the form, puts each problem under its field
 * and focuses the first, and otherwise writes at once (an unchanged event just closes); closing
 * with unsaved edits asks first, and nothing closes it while a write is in flight. Delete hands the
 * event to the page's own AlertDialog. Exported for test/company-dialogs-guard.test.ts.
 */
export function CalendarEventDialog({
  opening,
  event,
  employees,
  busy,
  onClose,
  onSave,
  onDelete,
  onOpenDesk,
  open = true,
  onOpenChangeComplete,
}: DialogPresenceProps & {
  opening: EventDraft;
  /** The stored event being edited, for its run facts; undefined when creating. */
  event: OrgCalendarItem | undefined;
  employees: OrgChartResponse["employees"];
  busy: boolean;
  onClose: () => void;
  /** Writes the draft; resolves with whether it landed. */
  onSave: (form: EventDraft) => Promise<boolean>;
  onDelete: (target: { agentId: string; name: string }) => void;
  onOpenDesk: (agentId: string) => void;
}) {
  const form = useFormDraft(opening, {
    normalize: (f) => ({
      ...f,
      title: f.title.trim(),
      period: f.period.trim(),
    }),
  });
  const draft = form.draft;
  const set = form.patch;
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const ids = useId();
  const id = (part: string) => `${ids}-${part}`;
  // Nothing is checked until the first press of Save; after it, each field is rechecked as it
  // changes (the kit's Forms pattern).
  const [submitted, setSubmitted] = useState(false);
  const errors = submitted ? eventErrors(draft) : {};
  const errorId = (part: keyof EventErrors) => (errors[part] ? id(`${part}-error`) : undefined);
  const save = () => {
    setSubmitted(true);
    const found = eventErrors(draft);
    const first = (["title", "agentId", "prompt", "startAt", "period"] as const).find(
      (k) => found[k] !== undefined,
    );
    if (first !== undefined) {
      document.getElementById(id(first === "agentId" ? "employee" : first))?.focus();
      return;
    }
    if (draft.editing !== null && !form.dirty) {
      onClose();
      return;
    }
    void onSave(draft);
  };
  const employeeItems = employees.map((e) => ({ value: e.agentId, label: e.name }));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
      {...(onOpenChangeComplete ? { onOpenChangeComplete } : {})}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {draft.editing !== null
              ? S.company.calendar.editTitle(event?.title?.trim() || draft.title || draft.name)
              : S.company.calendar.createTitle}
          </DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-6">
          {event?.invalidReason !== undefined && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertDescription>{event.invalidReason}</AlertDescription>
            </Alert>
          )}
          {event?.paused === true && (
            <Alert variant="warning">
              <TriangleAlertIcon />
              <AlertDescription>{S.company.calendar.pausedNote}</AlertDescription>
            </Alert>
          )}
          <FieldGroup>
            <Field data-invalid={errors.title ? true : undefined}>
              <FieldLabel htmlFor={id("title")}>{S.common.name}</FieldLabel>
              <Input
                id={id("title")}
                required
                aria-invalid={errors.title ? true : undefined}
                aria-describedby={errorId("title")}
                value={draft.title}
                onChange={(e) => set({ title: e.target.value })}
                placeholder={S.company.calendar.titlePlaceholder}
                autoComplete="off"
              />
              {errors.title && <FieldError id={errorId("title")}>{errors.title}</FieldError>}
            </Field>
            <Field data-invalid={errors.agentId ? true : undefined}>
              <FieldLabel htmlFor={id("employee")}>{S.company.calendar.employee}</FieldLabel>
              <Select
                items={employeeItems}
                value={draft.agentId}
                disabled={draft.editing !== null}
                onValueChange={(v) => set({ agentId: v === null ? "" : String(v) })}
              >
                <SelectTrigger
                  id={id("employee")}
                  className="w-full"
                  aria-required
                  aria-invalid={errors.agentId ? true : undefined}
                  aria-describedby={errorId("agentId")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {employeeItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      <EmployeeAvatar id={item.value} size={16} className="rounded-md" />
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.agentId && <FieldError id={errorId("agentId")}>{errors.agentId}</FieldError>}
            </Field>
            <Field data-invalid={errors.prompt ? true : undefined}>
              <FieldLabel htmlFor={id("prompt")}>{S.company.calendar.prompt}</FieldLabel>
              <Textarea
                id={id("prompt")}
                required
                aria-invalid={errors.prompt ? true : undefined}
                aria-describedby={errorId("prompt")}
                rows={3}
                value={draft.prompt}
                onChange={(e) => set({ prompt: e.target.value })}
                placeholder={S.company.calendar.promptHint}
              />
              {errors.prompt && <FieldError id={errorId("prompt")}>{errors.prompt}</FieldError>}
            </Field>
            <Field data-invalid={errors.startAt ? true : undefined}>
              <FieldLabel
                info={S.company.calendar.staggerHint}
                infoSubject={S.company.calendar.startAt}
              >
                {S.company.calendar.startAt}
              </FieldLabel>
              <DatePicker
                id={id("startAt")}
                mode="datetime"
                required
                aria-invalid={errors.startAt ? true : undefined}
                aria-describedby={errorId("startAt")}
                value={draft.startAt}
                onValueChange={(startAt) => set({ startAt })}
                aria-label={S.company.calendar.startAt}
                className="w-full"
              />
              {errors.startAt && <FieldError id={errorId("startAt")}>{errors.startAt}</FieldError>}
            </Field>
            <RepeatField
              id={id("period")}
              value={draft.period}
              error={errors.period}
              errorId={errorId("period")}
              onChange={(period) => set({ period })}
            />
            {(draft.period !== "" || draft.endAt !== "") && (
              <Field>
                <FieldLabel optional>{S.company.calendar.endAt}</FieldLabel>
                <DatePicker
                  mode="datetime"
                  value={draft.endAt}
                  onValueChange={(endAt) => set({ endAt })}
                  aria-label={S.company.calendar.endAt}
                  className="w-full"
                />
              </Field>
            )}
            {draft.editing !== null && (
              <Field orientation="horizontal">
                <FieldLabel htmlFor={id("enabled")}>{S.company.calendar.enabled}</FieldLabel>
                <Switch
                  id={id("enabled")}
                  checked={draft.enabled}
                  onCheckedChange={(v) => set({ enabled: v })}
                />
              </Field>
            )}
          </FieldGroup>
          {event !== undefined && (
            <DescriptionList size="sm">
              {event.nextFireAt !== undefined && (
                <DescriptionListItem>
                  <DescriptionListTerm>{S.company.calendar.nextFire}</DescriptionListTerm>
                  <DescriptionListDetails className="tabular-nums">
                    {formatDateTime(event.nextFireAt)}
                  </DescriptionListDetails>
                </DescriptionListItem>
              )}
              {event.lastFiredAt !== undefined && (
                <DescriptionListItem>
                  <DescriptionListTerm>{S.company.calendar.lastFired}</DescriptionListTerm>
                  <DescriptionListDetails className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                    {formatDateTime(event.lastFiredAt)}
                    {event.lastOutcome !== undefined && (
                      <span className={OUTCOME_INK[event.lastOutcome]}>
                        {S.company.calendarOutcomes[event.lastOutcome] ?? event.lastOutcome}
                      </span>
                    )}
                    {event.lastOutcome === "fired" && (
                      <Link
                        render={<button type="button" onClick={() => onOpenDesk(event.agentId)} />}
                      >
                        {S.company.openDesk}
                      </Link>
                    )}
                  </DescriptionListDetails>
                </DescriptionListItem>
              )}
              <DescriptionListItem>
                <DescriptionListTerm>{S.company.calendar.name}</DescriptionListTerm>
                <DescriptionListDetails>
                  <code>{`${event.name}.toml`}</code>
                </DescriptionListDetails>
              </DescriptionListItem>
            </DescriptionList>
          )}
        </DialogBody>
        <DialogFooter>
          {draft.editing !== null && (
            <Button
              variant="destructive"
              className="mr-auto"
              disabled={busy}
              onClick={() => {
                if (draft.editing !== null) onDelete(draft.editing);
              }}
            >
              {S.company.calendar.delete}
            </Button>
          )}
          <Button variant="outline" onClick={requestClose} disabled={busy}>
            {S.common.cancel}
          </Button>
          <Button disabled={busy} onClick={save}>
            {draft.editing !== null ? S.common.save : S.common.create}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
