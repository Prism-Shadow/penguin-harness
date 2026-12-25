/** The dialog that creates and edits one event of the organization's calendar. */
import { useId, useState } from "react";
import { flushSync } from "react-dom";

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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Switch,
  Textarea,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon, TriangleAlertIcon } from "lucide-react";
import {
  S,
  WhenField,
  formatDateTime,
  storedWhen,
  whenOf,
  whenProblem,
  type When,
  type WhenStored,
} from "@prismshadow/penguin-web/internal";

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
  when: When;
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

/** When a stored event runs, as it is written. */
const storedOf = ({ startAt, period, days, endAt }: OrgCalendarItem): WhenStored => ({
  startAt,
  ...(period !== undefined ? { period } : {}),
  ...(days !== undefined ? { days } : {}),
  ...(endAt !== undefined ? { endAt } : {}),
});

interface EventErrors {
  agentId?: string;
  title?: string;
  prompt?: string;
}

/** What is wrong with an event's draft, field by field, each with its fix; empty when it can be saved. */
function eventErrors(draft: EventDraft): EventErrors {
  const words = S.company.calendar;
  const out: EventErrors = {};
  if (draft.agentId === "") out.agentId = words.errEmployee;
  if (draft.title.trim() === "") out.title = words.errTitle;
  if (draft.prompt.trim() === "") out.prompt = words.errPrompt;
  return out;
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
  daysKnown,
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
  /** Whether the server knows days of the week (`OrgCalendarResponse.knowsDays`). */
  daysKnown: boolean;
  busy: boolean;
  onClose: () => void;
  /** Writes the draft and when it runs, as the server stores it; resolves with whether it landed. */
  onSave: (form: EventDraft, when: WhenStored) => Promise<boolean>;
  onDelete: (target: { agentId: string; name: string }) => void;
  onOpenDesk: (agentId: string) => void;
}) {
  const form = useFormDraft(opening, {
    normalize: (f) => ({
      ...f,
      title: f.title.trim(),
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
  // An edit that leaves the time alone sends it back as it was written, also a time that has passed.
  const kept =
    event !== undefined && JSON.stringify(draft.when) === JSON.stringify(whenOf(event))
      ? event
      : null;
  const save = () => {
    if (
      Object.keys(eventErrors(draft)).length > 0 ||
      (kept === null && whenProblem(draft.when, new Date()) !== undefined)
    ) {
      // Drawn first: the focus goes to the first field that says what is wrong.
      flushSync(() => setSubmitted(true));
      document
        .getElementById(id("fields"))
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
      return;
    }
    if (draft.editing !== null && !form.dirty) {
      onClose();
      return;
    }
    void onSave(draft, kept === null ? storedWhen(draft.when) : storedOf(kept));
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
      <DialogContent placement="top" className="sm:max-w-lg">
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
          {/* While it is written nothing can be typed: a write that lands closes the form. */}
          <FieldGroup id={id("fields")} inert={busy}>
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
            <WhenField
              value={draft.when}
              onValueChange={(when) => set({ when })}
              daysKnown={daysKnown}
              checked={submitted && kept === null}
              chooseStart
            />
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
            {busy && <Spinner />}
            {busy ? S.common.saving : draft.editing !== null ? S.common.save : S.common.create}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
