// Several steps in a row, each checked before the next, and a last look before it is done (a wizard).
// What is being made stands beside the form and grows with every answer; on a phone above it.
// Take it where one answer decides what comes next, or a form is too long for one sight; else `edit-dialog`.
// Copy it with cp, then change the copy. It goes into a `PageFrame`, which gives it its margin.
// Replace `Order`, STEPS, the fields of each step, `Frame` and TEXT; delete `Example`.
// When it checks, and what an error says: kit/flows/forms.md. What to draw: reference/design.md.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleCheckIcon } from "lucide-react";
// prettier-ignore
import {
  Button, DatePicker, DescriptionList, DescriptionListDetails, DescriptionListItem,
  DescriptionListTerm, Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle, Field, FieldError,
  FieldGroup, FieldLabel, Input, NumberInput, NumberInputDecrement, NumberInputGroup,
  NumberInputIncrement, NumberInputInput, Segmented, SegmentedItem, Stepper, StepperContent,
  StepperIndicator, StepperItem, StepperTitle, useFormDraft, useKitLocale, type KitLocale,
} from "@prismshadow/penguin-kit";

/** Each wood in the light, and where the light doesn't reach. */
const WOODS = {
  oak: ["#c99a5b", "#a9793e"],
  walnut: ["#6b4630", "#4d3020"],
  ash: ["#e6d5b8", "#c9b48f"],
};
/** A frame to be made. Lengths in centimetres. */
type Order = {
  name: string;
  width: number | null;
  height: number | null;
  wood: keyof typeof WOODS;
  day: string;
};
const NEW: Order = { name: "", width: 40, height: 30, wood: "oak", day: "" };
const STEPS = ["picture", "frame", "check"] as const;

const en = {
  steps: { picture: "The picture", frame: "The frame", check: "Check" },
  name: "What is in the picture",
  width: "Width in cm",
  height: "Height in cm",
  wood: "Wood",
  woods: { oak: "Oak", walnut: "Walnut", ash: "Ash" },
  day: "Needed by",
  size: "Size",
  wrong: {
    name: "Say what it is, so that you find it again.",
    width: "Enter 1 cm or more.",
    height: "Enter 1 cm or more.",
    day: "Choose a day.",
  },
  soFar: "So far",
  nameless: "Your picture",
  back: "Back",
  next: "Next",
  create: "Order the frame",
  creating: "Ordering…",
  notCreated: "The frame wasn’t ordered. Try again.",
  created: (name: string) => `The frame for “${name}” is ordered`,
  another: "Order another",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    steps: { picture: "画", frame: "框", check: "核对" },
    name: "画的是什么",
    width: "宽（厘米）",
    height: "高（厘米）",
    wood: "木料",
    woods: { oak: "橡木", walnut: "胡桃木", ash: "白蜡木" },
    day: "哪天要",
    size: "尺寸",
    wrong: {
      name: "请写上画的内容，方便以后找到。",
      width: "请填写宽度，至少 1 厘米。",
      height: "请填写高度，至少 1 厘米。",
      day: "请选择日期。",
    },
    soFar: "目前的样子",
    nameless: "你的画",
    back: "上一步",
    next: "下一步",
    create: "定做画框",
    creating: "正在提交…",
    notCreated: "画框没有定做成功，请重试。",
    created: (name) => `“${name}”的画框已经定好`,
    another: "再定一个",
  },
};

/** The frame as it stands: its proportions and its wood. */
function Frame({ order, className }: { order: Order; className?: string }) {
  const [wide, high] = [order.width || 40, order.height || 30];
  const scale = 150 / Math.max(wide, high);
  const [w, h] = [Math.max(wide * scale, 24), Math.max(high * scale, 24)];
  const [light, shade] = WOODS[order.wood];
  return (
    <svg viewBox="0 0 220 200" className={className} aria-hidden="true">
      <g transform={`translate(${110 - w / 2} ${100 - h / 2})`}>
        <rect x="-8" y="-4" width={w + 24} height={h + 24} fill="#000" opacity=".14" />
        <rect x="-12" y="-12" width={w + 24} height={h + 24} fill={light} />
        <path d={`M-12 ${h + 12}H${w + 12}V-12L${w} 0V${h}H0Z`} fill={shade} />
        <rect width={w} height={h} fill="#fbf8f1" />
        <rect x={w * 0.12} y={h * 0.12} width={w * 0.76} height={h * 0.76} fill="#8fb3bd" />
        <path
          d={`M${w * 0.12} ${h * 0.88}V${h * 0.66}L${w * 0.4} ${h * 0.44}L${w * 0.62} ${h * 0.64}L${w * 0.74} ${h * 0.54}L${w * 0.88} ${h * 0.68}V${h * 0.88}Z`}
          fill="#3f6659"
        />
      </g>
    </svg>
  );
}

type Props = {
  /** Where it starts from: what is known already. */
  start?: Order;
  /** Stores it, and throws when that fails. */
  create: (order: Order) => Promise<unknown>;
};

export function FrameSteps({ start = NEW, create }: Props) {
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
    width: draft.width === null,
    height: draft.height === null,
    day: !draft.day,
  };
  /** What has to be right before a step is left. */
  const asks: Record<(typeof STEPS)[number], (keyof typeof wrong)[]> = {
    picture: ["name", "width", "height"],
    frame: ["day"],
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
  const size = `${draft.width ?? "–"} × ${draft.height ?? "–"} cm`;
  const day =
    draft.day && new Date(`${draft.day}T00:00`).toLocaleDateString(locale, { dateStyle: "full" });
  const facts = {
    [t.name]: draft.name,
    [t.size]: size,
    [t.wood]: t.woods[draft.wood],
    [t.day]: day,
  };
  const length = (field: "width" | "height") => (
    <Field data-invalid={pressed && wrong[field] ? true : undefined}>
      <FieldLabel htmlFor={field}>{t[field]}</FieldLabel>
      <NumberInput
        min={1}
        max={300}
        value={draft[field]}
        onValueChange={(value) => patch({ [field]: value })}
      >
        <NumberInputGroup>
          <NumberInputDecrement />
          <NumberInputInput id={field} aria-invalid={pressed && wrong[field]} />
          <NumberInputIncrement />
        </NumberInputGroup>
      </NumberInput>
      {error(field)}
    </Field>
  );
  return (
    <div className="grid items-start gap-6 md:grid-cols-[1fr_20rem] md:gap-12">
      <aside className="flex items-center gap-5 rounded-2xl bg-surface p-4 md:order-last md:flex-col md:items-stretch md:p-6">
        <Frame order={draft} className="w-28 shrink-0 md:w-full" />
        <div className="min-w-0">
          <h2 className="text-sm text-muted-foreground">{t.soFar}</h2>
          <p className="font-serif text-2xl font-semibold wrap-anywhere">
            {draft.name || t.nameless}
          </p>
          <p>
            {size} · {t.woods[draft.wood]}
          </p>
          {day ? <p>{day}</p> : null}
        </div>
      </aside>
      <div className="flex min-w-0 flex-col gap-8">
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
          {now === "picture" ? (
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
              <div className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-4">
                {length("width")}
                {length("height")}
              </div>
            </FieldGroup>
          ) : now === "frame" ? (
            <FieldGroup>
              <Field>
                <FieldLabel id="wood">{t.wood}</FieldLabel>
                <Segmented
                  aria-labelledby="wood"
                  value={draft.wood}
                  onValueChange={(wood) => patch({ wood: wood as Order["wood"] })}
                >
                  {(Object.keys(WOODS) as Order["wood"][]).map((wood) => (
                    <SegmentedItem key={wood} value={wood}>
                      {t.woods[wood]}
                    </SegmentedItem>
                  ))}
                </Segmented>
              </Field>
              <Field data-invalid={pressed && wrong.day ? true : undefined}>
                <FieldLabel htmlFor="day">{t.day}</FieldLabel>
                <DatePicker id="day" value={draft.day} onValueChange={(day) => patch({ day })} />
                {error("day")}
              </Field>
            </FieldGroup>
          ) : (
            <DescriptionList>
              {Object.entries(facts).map(([term, is]) => (
                <DescriptionListItem key={term}>
                  <DescriptionListTerm>{term}</DescriptionListTerm>
                  <DescriptionListDetails>{is}</DescriptionListDetails>
                </DescriptionListItem>
              ))}
            </DescriptionList>
          )}
          {failed ? <FieldError>{t.notCreated}</FieldError> : null}
          <div className="flex justify-between gap-2">
            {step > 0 ? (
              <Button type="button" variant="outline" disabled={busy} onClick={() => go(step - 1)}>
                {t.back}
              </Button>
            ) : null}
            <Button
              id="send"
              type="submit"
              className="ms-auto"
              disabled={busy}
              focusableWhenDisabled
            >
              {now === "check" ? (busy ? t.creating : t.create) : t.next}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Example data. Your page sends the order to its handler.
export function Example(props: Partial<Props>) {
  return <FrameSteps create={async () => {}} {...props} />;
}
