// Settings in groups: a switch and a choice hold at once, typed values wait for Save.
// Take it for an app's own settings, or the settings of one thing in it.
// Copy it with cp, then change the copy. It goes into a `PageFrame`, which gives it its margin.
// Replace `Settings`, the rows and TEXT: a group for each subject, its icons in one color; delete `Example`.
// How a form checks and says what is wrong: kit/flows/forms.md.
import { useState, type ReactNode } from "react";
import { BellIcon, CircleAlertIcon, CoinsIcon, StoreIcon, TimerIcon } from "lucide-react";
// prettier-ignore
import {
  Alert, AlertAction, AlertTitle, Button, FieldError, Input, InsetGroup, InsetGroupContent,
  InsetGroupFooter, InsetGroupLabel, Item, ItemActions, ItemContent, ItemDescription, ItemMedia,
  ItemTitle, NumberInput, NumberInputDecrement, NumberInputGroup, NumberInputIncrement,
  NumberInputInput, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton,
  Switch, toast, useFormDraft, useKitLocale, type KindColor, type KitLocale,
} from "@prismshadow/penguin-kit";

type Settings = { name: string; days: number | null; currency: string; reminders: boolean };

const en = {
  shop: "Invoices",
  name: "Business name",
  nameHint: "On every invoice, at the top",
  days: "Days to pay",
  nameMissing: "Enter a name.",
  daysWrong: "Enter 1 to 90 days.",
  money: "Money and reminders",
  currency: "Currency",
  currencies: { USD: "US dollar", EUR: "Euro", CNY: "Renminbi" },
  reminders: "Reminders",
  remindersHint: "One email on the day an invoice is due",
  save: "Save",
  saving: "Saving…",
  reset: "Reset",
  saved: "Saved",
  undo: "Undo",
  notSaved: "Not saved. Try again.",
  loadFailed: "The settings couldn’t be loaded",
  again: "Try again",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    shop: "账单",
    name: "商家名称",
    nameHint: "显示在每张账单顶部",
    days: "付款期限（天）",
    nameMissing: "请填写名称。",
    daysWrong: "请填写 1 到 90 天。",
    money: "货币和提醒",
    currency: "货币",
    currencies: { USD: "美元", EUR: "欧元", CNY: "人民币" },
    reminders: "到期提醒",
    remindersHint: "账单到期当天发送一封邮件",
    save: "保存",
    saving: "正在保存…",
    reset: "还原",
    saved: "已保存",
    undo: "撤销",
    notSaved: "没有保存，请重试。",
    loadFailed: "设置加载失败",
    again: "重试",
  },
};

/** A setting: its icon, its name, a hint or what is wrong with it, and at the right its control. */
function Row({
  id,
  icon,
  color,
  hint,
  wrong,
  children,
}: {
  id: keyof Settings;
  icon: ReactNode;
  color: KindColor;
  hint?: string;
  wrong?: string | false;
  children: ReactNode;
}) {
  return (
    <Item>
      <ItemMedia variant="icon" color={color}>
        {icon}
      </ItemMedia>
      <ItemContent>
        <ItemTitle id={`${id}-is`}>{TEXT[useKitLocale()][id]}</ItemTitle>
        {wrong ? (
          <FieldError id={`${id}-wrong`}>{wrong}</FieldError>
        ) : hint ? (
          <ItemDescription>{hint}</ItemDescription>
        ) : null}
      </ItemContent>
      <ItemActions>{children}</ItemActions>
    </Item>
  );
}

type Props = {
  /** `null` while they load. */
  settings: Settings | null;
  failed?: boolean;
  again: () => void;
  /** Stores what is new, and throws when that fails. */
  save: (part: Partial<Settings>) => Promise<unknown>;
};

export function SettingsGroups({ settings, failed, again, save }: Props) {
  const t = TEXT[useKitLocale()];
  if (!settings && failed)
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
  if (!settings)
    return (
      <div
        aria-busy="true"
        className="mx-auto flex w-full max-w-3xl animate-in flex-col gap-8 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
      >
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );

  /** A change that holds at once; Undo puts back only what it changed. */
  async function set(part: Partial<Settings>, before?: Partial<Settings>) {
    try {
      await save(part);
      if (before)
        toast.add({
          title: t.saved,
          actionProps: { children: t.undo, onClick: () => void set(before) },
        });
    } catch {
      toast.add({ title: t.notSaved });
    }
  }
  const currencies = Object.entries(t.currencies).map(([value, label]) => ({ value, label }));

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <Typed settings={settings} save={save} />
      <InsetGroup>
        <InsetGroupLabel>{t.money}</InsetGroupLabel>
        <InsetGroupContent>
          <Row id="currency" icon={<CoinsIcon />} color="teal">
            <Select
              items={currencies}
              value={settings.currency}
              onValueChange={(currency) =>
                currency && void set({ currency }, { currency: settings.currency })
              }
            >
              <SelectTrigger variant="plain" aria-labelledby="currency-is">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {currencies.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
          <Row id="reminders" icon={<BellIcon />} color="teal" hint={t.remindersHint}>
            <Switch
              aria-labelledby="reminders-is"
              checked={settings.reminders}
              onCheckedChange={(reminders) => void set({ reminders })}
            />
          </Row>
        </InsetGroupContent>
      </InsetGroup>
    </div>
  );
}

/** Typed values: they are checked and saved together, and Reset takes back what was typed. */
function Typed({ settings, save }: { settings: Settings; save: Props["save"] }) {
  const t = TEXT[useKitLocale()];
  const form = useFormDraft({ name: settings.name, days: settings.days });
  const { draft, patch, dirty } = form;
  const [pressed, setPressed] = useState(false);
  const [busy, setBusy] = useState(false);
  const noName = pressed && !draft.name.trim();
  const noDays = pressed && draft.days === null;

  async function submit() {
    setPressed(true);
    if (!draft.name.trim()) return document.getElementById("name")?.focus();
    if (draft.days === null) return document.getElementById("days")?.focus();
    setBusy(true);
    try {
      await form.save(async (sent) => (await save(sent), sent));
      setPressed(false);
    } catch {
      toast.add({ title: t.notSaved });
    }
    setBusy(false);
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <InsetGroup>
        <InsetGroupLabel>{t.shop}</InsetGroupLabel>
        <InsetGroupContent>
          <Row
            id="name"
            icon={<StoreIcon />}
            color="blue"
            hint={t.nameHint}
            wrong={noName && t.nameMissing}
          >
            <Input
              id="name"
              className="w-52"
              aria-labelledby="name-is"
              aria-invalid={noName}
              aria-describedby={noName ? "name-wrong" : undefined}
              value={draft.name}
              onChange={(event) => patch({ name: event.target.value })}
            />
          </Row>
          <Row id="days" icon={<TimerIcon />} color="blue" wrong={noDays && t.daysWrong}>
            <NumberInput
              className="w-40"
              min={1}
              max={90}
              value={draft.days}
              onValueChange={(days) => patch({ days })}
            >
              <NumberInputGroup>
                <NumberInputDecrement />
                <NumberInputInput
                  id="days"
                  aria-labelledby="days-is"
                  aria-invalid={noDays}
                  aria-describedby={noDays ? "days-wrong" : undefined}
                />
                <NumberInputIncrement />
              </NumberInputGroup>
            </NumberInput>
          </Row>
          <InsetGroupFooter open={dirty}>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={form.reset}>
              {t.reset}
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? t.saving : t.save}
            </Button>
          </InsetGroupFooter>
        </InsetGroupContent>
      </InsetGroup>
    </form>
  );
}

// Example data. Your page passes what its handler has stored.
export function Example(props: Partial<Props>) {
  const zh = useKitLocale() === "zh";
  const [settings, setSettings] = useState<Settings>({
    name: zh ? "示例工作室" : "Example Studio",
    days: 14,
    currency: "USD",
    reminders: true,
  });
  return (
    <SettingsGroups
      settings={settings}
      again={() => {}}
      save={async (part) => setSettings((now) => ({ ...now, ...part }))}
      {...props}
    />
  );
}
