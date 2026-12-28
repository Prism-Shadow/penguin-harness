// The one answer people open the app for, in one large line, beside a drawing that the figures move.
// It is a line of the page, not a banner: 170 px high, and the list or the chart begins under it.
// Take it where one thing matters now: what is next, what is left, how today stands. Where the first
// row of a list is that thing, draw that row larger instead.
// Copy it with cp, then change the copy. It goes into a `PageFrame`, which gives it its margin.
// Replace `Reading`, `Roof` (draw your own subject) and TEXT; delete `Example`.
// Whether your page needs a drawing at all: reference/design.md.
import { CircleAlertIcon } from "lucide-react";
// prettier-ignore
import {
  Alert, AlertAction, AlertTitle, Button, Skeleton, useKitLocale, type KitLocale,
} from "@prismshadow/penguin-kit";

type Reading = {
  /** Kilowatts now, and what the roof can make at most. */
  now: number;
  most: number;
  /** Kilowatt hours today: made, and used in the house. */
  made: number;
  used: number;
  /** The hour of the day, 0 to 24. */
  hour: number;
};

const en = {
  now: "On the roof now",
  says: (spare: number) =>
    spare >= 0
      ? `${spare.toFixed(1)} kWh more than the house has used today`
      : `${(-spare).toFixed(1)} kWh less than the house has used today`,
  made: "Made today",
  used: "Used today",
  share: "Of what the roof can do",
  nothing: "No reading yet. The first one comes with the sun.",
  loadFailed: "The readings couldn’t be loaded",
  again: "Try again",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    now: "屋顶现在",
    says: (spare) =>
      spare >= 0
        ? `比家里今天用掉的多 ${spare.toFixed(1)} 度`
        : `比家里今天用掉的少 ${(-spare).toFixed(1)} 度`,
    made: "今天发电",
    used: "今天用电",
    share: "占屋顶能力",
    nothing: "还没有读数，太阳出来就有了。",
    loadFailed: "读数加载失败",
    again: "重试",
  },
};

/** A roof under the sun: the sun stands where the hour puts it, a panel is lit for each share. */
function Roof({ reading, className }: { reading: Reading; className?: string }) {
  const day = Math.min(Math.max((reading.hour - 5) / 15, 0), 1);
  const [x, y] = [30 + 260 * day, 128 - 96 * Math.sin(Math.PI * day)];
  const lit = Math.round((12 * reading.now) / Math.max(reading.most, 0.1));
  return (
    <svg viewBox="0 0 320 180" className={className} aria-hidden="true">
      <circle cx={x} cy={y} r="42" fill="#ffd166" opacity=".16" />
      <circle cx={x} cy={y} r="25" fill="#ffd166" />
      <path d="M0 180V150Q80 122 170 146T320 134V180Z" fill="#3f6b5c" />
      <path d="M92 104H246V180H92Z" fill="#f3e9d8" />
      <path d="M66 108 104 48H232L270 108Z" fill="#b5533c" />
      {Array.from({ length: 12 }, (_, i) => {
        const [row, column] = [Math.floor(i / 6), i % 6];
        return (
          <path
            key={i}
            transform={`translate(${108 + column * 20 - row * 3} ${56 + row * 24})`}
            d="M2 0H18L20 20H0Z"
            fill={i < lit ? "#8fd3f4" : "#2b4257"}
          />
        );
      })}
      <path d="M150 134H176V180H150Z" fill="#7a4a35" />
      <path d="M108 128H132V150H108ZM196 128H220V150H196Z" fill="#8fb8c9" />
    </svg>
  );
}

type Props = {
  /** `null` while it loads, `undefined` when there is none yet. */
  reading: Reading | null | undefined;
  failed?: boolean;
  again: () => void;
};

export function Lead({ reading, failed, again }: Props) {
  const t = TEXT[useKitLocale()];
  if (failed)
    return (
      <Alert variant="destructive">
        <CircleAlertIcon />
        <AlertTitle>{t.loadFailed}</AlertTitle>
        <AlertAction>
          <Button variant="outline" size="sm" onClick={again}>
            {t.again}
          </Button>
        </AlertAction>
      </Alert>
    );
  if (reading === null) return <Skeleton className="h-40 w-full rounded-2xl" />;
  if (!reading) return <p className="text-lg text-muted-foreground">{t.nothing}</p>;
  const facts = [
    [t.made, `${reading.made.toFixed(1)} kWh`],
    [t.used, `${reading.used.toFixed(1)} kWh`],
    [t.share, `${Math.round((100 * reading.now) / Math.max(reading.most, 0.1))} %`],
  ];
  return (
    <section className="flex items-end gap-6 border-b pb-px sm:gap-12">
      <div className="min-w-0 flex-1 pb-4">
        <h2 className="text-base text-muted-foreground">{t.now}</h2>
        <p className="text-5xl leading-tight font-semibold tabular-nums sm:text-7xl sm:leading-tight">
          {reading.now.toFixed(1)}
          <span className="text-2xl"> kW</span>
        </p>
        <p className="text-base">{t.says(reading.made - reading.used)}</p>
      </div>
      <dl className="hidden gap-x-8 gap-y-1 pb-4 text-base lg:grid lg:grid-cols-[auto_auto]">
        {facts.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="text-end font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {/* It stands on the line, on the page's own ground. */}
      <Roof reading={reading} className="-mb-px w-32 shrink-0 sm:w-64" />
    </section>
  );
}

// Example data. Your page passes what its handler has.
export function Example(props: Partial<Props>) {
  const reading = { now: 3.4, most: 5.2, made: 14.6, used: 9.1, hour: 14.5 };
  return <Lead reading={reading} again={() => {}} {...props} />;
}
