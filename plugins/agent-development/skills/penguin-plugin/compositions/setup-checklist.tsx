// Nothing there yet, and the few steps that lead to the first real use; then the app itself.
// Take it where an app is of no use before something is set up. One missing thing alone is an Empty.
// Copy it with cp, then change the copy. It goes into a `PageFrame`, which gives it its margin.
// Replace STEPS, what each button opens and TEXT; delete `Example`. Three or four steps, no more.
// What to say to somebody new: kit/flows/onboarding.md, kit/flows/empty-states.md.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlertIcon, ReceiptTextIcon } from "lucide-react";
// prettier-ignore
import {
  Alert, AlertAction, AlertTitle, Button, Empty, EmptyContent, EmptyDescription, EmptyHeader,
  EmptyMedia, EmptyTitle, Skeleton, Stepper, StepperContent, StepperDescription, StepperIndicator,
  StepperItem, StepperTitle, useKitLocale, type KitLocale,
} from "@prismshadow/penguin-kit";

const STEPS = ["business", "product", "invoice"] as const;
type Step = (typeof STEPS)[number];

const en = {
  title: "Your first invoice in three steps",
  progress: (done: number, all: number) => `${done} of ${all} done`,
  steps: {
    business: {
      title: "Business details",
      hint: "They stand on every invoice",
      do: "Enter details",
    },
    product: { title: "A product or a service", hint: "One is enough to begin", do: "Add product" },
    invoice: {
      title: "The invoice",
      hint: "Nothing is sent before you say so",
      do: "Create invoice",
    },
  } satisfies Record<Step, object>,
  loadFailed: "This page couldn’t be loaded",
  again: "Try again",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    title: "三步开出第一张账单",
    progress: (done, all) => `已完成 ${done}/${all}`,
    steps: {
      business: { title: "商家信息", hint: "会显示在每张账单上", do: "填写信息" },
      product: { title: "一个商品或服务", hint: "先有一个就够了", do: "添加商品" },
      invoice: { title: "账单", hint: "确认之前不会发送", do: "创建账单" },
    },
    loadFailed: "页面加载失败",
    again: "重试",
  },
};

type Props = {
  /** The steps that are done, told by the data itself: a product exists. `null` while it loads. */
  done: Step[] | null;
  failed?: boolean;
  again: () => void;
  /** Opens what a step needs. */
  open: (step: Step) => void;
  /** The app, once every step is done. */
  children: ReactNode;
};

export function Setup({ done, failed, again, open, children }: Props) {
  const t = TEXT[useKitLocale()];
  const next = STEPS.find((step) => !done?.includes(step));
  // The button of a finished step is gone: the keyboard goes on to the next one, or to the app.
  const count = done?.length;
  const before = useRef(count);
  useEffect(() => {
    const more = before.current !== undefined && (count ?? 0) > before.current;
    before.current = count;
    if (more && document.activeElement === document.body)
      document.getElementById("next-step")?.focus();
  }, [count]);

  if (!done)
    return failed ? (
      <Alert variant="destructive">
        <CircleAlertIcon />
        <AlertTitle>{t.loadFailed}</AlertTitle>
        <AlertAction>
          <Button variant="outline" size="sm" onClick={again}>
            {t.again}
          </Button>
        </AlertAction>
      </Alert>
    ) : (
      <div
        aria-busy="true"
        className="mx-auto flex w-full max-w-sm animate-in flex-col gap-4 py-12 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
      >
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  if (!next)
    return (
      <div id="next-step" tabIndex={-1} className="outline-none">
        {children}
      </div>
    );

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon" color="blue">
          <ReceiptTextIcon />
        </EmptyMedia>
        <EmptyTitle>{t.title}</EmptyTitle>
        <EmptyDescription role="status">{t.progress(done.length, STEPS.length)}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Stepper orientation="vertical" className="w-full text-start">
          {STEPS.map((step) => (
            <StepperItem
              key={step}
              status={done.includes(step) ? "complete" : step === next ? "current" : "upcoming"}
            >
              <StepperIndicator />
              <StepperContent>
                <StepperTitle>{t.steps[step].title}</StepperTitle>
                {step === next ? (
                  <>
                    <StepperDescription>{t.steps[step].hint}</StepperDescription>
                    <Button id="next-step" className="mt-2 self-start" onClick={() => open(step)}>
                      {t.steps[step].do}
                    </Button>
                  </>
                ) : null}
              </StepperContent>
            </StepperItem>
          ))}
        </Stepper>
      </EmptyContent>
    </Empty>
  );
}

// Example data: each button counts its step as done. Your page opens a form instead.
export function Example(props: Partial<Props>) {
  const [done, setDone] = useState<Step[]>(["business"]);
  return (
    <Setup done={done} again={() => {}} open={(step) => setDone([...done, step])} {...props}>
      <Button variant="outline" onClick={() => setDone([])}>
        {TEXT[useKitLocale()].again}
      </Button>
    </Setup>
  );
}
