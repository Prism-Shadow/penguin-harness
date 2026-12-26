// Several steps in a row, each checked before the next, and a last look before it is done (a wizard).
// Take it where one answer decides what comes next, or a form is too long for one sight; else `edit-dialog`.
// Copy it with cp, then change the copy. It goes into a `PageFrame`, which gives it its margin.
// Replace `Workshop`, STEPS, the fields of each step and TEXT; delete `Example`.
// When it checks, and what an error says: kit/flows/forms.md.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleCheckIcon } from "lucide-react";
// prettier-ignore
import {
  Button, DatePicker, DescriptionList, DescriptionListDetails, DescriptionListItem,
  DescriptionListTerm, Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle, Field, FieldError,
  FieldGroup, FieldLabel, Input, NumberInput, NumberInputDecrement, NumberInputGroup,
  NumberInputIncrement, NumberInputInput, Stepper, StepperContent, StepperIndicator, StepperItem,
  StepperTitle, useFormDraft, useKitLocale, type KitLocale,
} from "@prismshadow/penguin-kit";

type Workshop = { name: string; place: string; day: string; seats: number | null };
const NEW: Workshop = { name: "", place: "", day: "", seats: 12 };
const STEPS = ["what", "when", "check"] as const;

const en = {
  steps: { what: "What and where", when: "When and for how many", check: "Check" },
  name: "Name",
  place: "Place",
  day: "Day",
  seats: "Seats",
  wrong: { name: "Enter a name.", day: "Choose a day.", seats: "Enter 1 seat or more." },
  back: "Back",
  next: "Next",
  create: "Create workshop",
  creating: "Creating…",
  notCreated: "The workshop wasn’t created. Try again.",
  created: (name: string) => `“${name}” is ready`,
  another: "Create another",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    steps: { what: "内容和地点", when: "时间和人数", check: "核对" },
    name: "名称",
    place: "地点",
    day: "日期",
    seats: "名额",
    wrong: { name: "请填写名称。", day: "请选择日期。", seats: "请填写名额，至少 1 个。" },
    back: "上一步",
    next: "下一步",
    create: "创建工作坊",
    creating: "正在创建…",
    notCreated: "工作坊没有创建，请重试。",
    created: (name) => `“${name}”已创建`,
    another: "再建一个",
  },
};

type Props = {
  /** Where it starts from: what is known already. */
  start?: Workshop;
  /** Stores it, and throws when that fails. */
  create: (workshop: Workshop) => Promise<unknown>;
};

export function WorkshopSteps({ start = NEW, create }: Props) {
  const locale = useKitLocale();
  const t = TEXT[locale];
  const { draft, patch, adopt } = useFormDraft(start);
  const [step, setStep] = useState(0);
  const [pressed, setPressed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [created, setCreated] = useState("");

  const wrong = {
    name: !draft.name.trim(),
    day: !draft.day,
    seats: draft.seats === null,
  };
  /** What has to be right before a step is left. */
  const asks: Record<(typeof STEPS)[number], (keyof typeof wrong)[]> = {
    what: ["name"],
    when: ["day", "seats"],
    check: [],
  };
  const now = STEPS[step]!;

  // The keyboard goes along: to the first field to fill of the step that has come.
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    document.getElementById(asks[now][0] ?? "send")?.focus();
  });

  function go(to: number) {
    setPressed(false);
    setFailed(false);
    setStep(to);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPressed(true);
    const first = asks[now].find((field) => wrong[field]);
    if (first) return document.getElementById(first)?.focus();
    if (step < STEPS.length - 1) return go(step + 1);
    setBusy(true);
    setFailed(false);
    try {
      await create(draft);
      setCreated(draft.name);
      adopt(NEW);
      go(0);
    } catch {
      setFailed(true);
    }
    setBusy(false);
  }

  if (created)
    return (
      <Empty role="status">
        <EmptyHeader>
          <EmptyMedia variant="icon" className="text-success">
            <CircleCheckIcon />
          </EmptyMedia>
          <EmptyTitle>{t.created(created)}</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button autoFocus variant="outline" onClick={() => setCreated("")}>
            {t.another}
          </Button>
        </EmptyContent>
      </Empty>
    );

  const error = (field: keyof typeof wrong) =>
    pressed && wrong[field] ? <FieldError>{t.wrong[field]}</FieldError> : null;
  const facts = {
    [t.name]: draft.name,
    [t.place]: draft.place,
    [t.day]:
      draft.day && new Date(`${draft.day}T00:00`).toLocaleDateString(locale, { dateStyle: "full" }),
    [t.seats]: draft.seats,
  };
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-8">
      <Stepper value={step}>
        {STEPS.map((id) => (
          <StepperItem key={id}>
            <StepperIndicator />
            <StepperContent>
              <StepperTitle>{t.steps[id]}</StepperTitle>
            </StepperContent>
          </StepperItem>
        ))}
      </Stepper>
      <form noValidate className="flex flex-col gap-6" onSubmit={(event) => void submit(event)}>
        {now === "what" ? (
          <FieldGroup>
            <Field data-invalid={pressed && wrong.name ? true : undefined}>
              <FieldLabel htmlFor="name">{t.name}</FieldLabel>
              <Input
                id="name"
                value={draft.name}
                aria-invalid={pressed && wrong.name}
                onChange={(event) => patch({ name: event.target.value })}
              />
              {error("name")}
            </Field>
            <Field>
              <FieldLabel htmlFor="place" optional>
                {t.place}
              </FieldLabel>
              <Input
                id="place"
                value={draft.place}
                onChange={(event) => patch({ place: event.target.value })}
              />
            </Field>
          </FieldGroup>
        ) : now === "when" ? (
          <FieldGroup>
            <Field data-invalid={pressed && wrong.day ? true : undefined}>
              <FieldLabel htmlFor="day">{t.day}</FieldLabel>
              <DatePicker id="day" value={draft.day} onValueChange={(day) => patch({ day })} />
              {error("day")}
            </Field>
            <Field data-invalid={pressed && wrong.seats ? true : undefined}>
              <FieldLabel htmlFor="seats">{t.seats}</FieldLabel>
              <NumberInput
                className="w-36"
                min={1}
                value={draft.seats}
                onValueChange={(seats) => patch({ seats })}
              >
                <NumberInputGroup>
                  <NumberInputDecrement />
                  <NumberInputInput id="seats" aria-invalid={pressed && wrong.seats} />
                  <NumberInputIncrement />
                </NumberInputGroup>
              </NumberInput>
              {error("seats")}
            </Field>
          </FieldGroup>
        ) : (
          <DescriptionList>
            {Object.entries(facts).map(([term, is]) =>
              is ? (
                <DescriptionListItem key={term}>
                  <DescriptionListTerm>{term}</DescriptionListTerm>
                  <DescriptionListDetails>{is}</DescriptionListDetails>
                </DescriptionListItem>
              ) : null,
            )}
          </DescriptionList>
        )}
        {failed ? <FieldError>{t.notCreated}</FieldError> : null}
        <div className="flex justify-between gap-2">
          {step > 0 ? (
            <Button type="button" variant="outline" disabled={busy} onClick={() => go(step - 1)}>
              {t.back}
            </Button>
          ) : null}
          <Button id="send" type="submit" className="ms-auto" disabled={busy} focusableWhenDisabled>
            {now === "check" ? (busy ? t.creating : t.create) : t.next}
          </Button>
        </div>
      </form>
    </div>
  );
}

// Example data. Your page sends the workshop to its handler.
export function Example(props: Partial<Props>) {
  return <WorkshopSteps create={async () => {}} {...props} />;
}
