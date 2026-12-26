// A dialog that creates a thing or edits one, with errors beside their fields.
// Take it for a form of up to about eight fields; a longer one is a page or the steps of `steps`.
// Copy it with cp, then change the copy.
// Replace `Product`, the fields, what is checked and TEXT; delete `Example`.
// When it checks, and what an error says: kit/flows/forms.md.
import { useRef, useState, type FormEvent } from "react";
// prettier-ignore
import {
  Button, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle, Field,
  FieldError, FieldGroup, FieldLabel, Input, NumberInput, NumberInputDecrement, NumberInputGroup,
  NumberInputIncrement, NumberInputInput, Select, SelectContent, SelectItem, SelectTrigger,
  SelectValue, Switch, Textarea, useFormDraft, useGuardedClose, useKitLocale, type KitLocale,
} from "@prismshadow/penguin-kit";

/** Without an `id` it is new. An empty number is `null`, an empty text "". */
type Product = {
  id?: string;
  name: string;
  unit: string;
  price: number | null;
  note: string;
  offered: boolean;
};
const NEW: Product = { name: "", unit: "piece", price: null, note: "", offered: true };

const en = {
  add: "New product",
  edit: "Edit product",
  name: "Name",
  unit: "Sold by",
  units: { piece: "Piece", hour: "Hour", box: "Box" },
  price: "Price in dollars",
  note: "Description",
  offered: "Can be ordered",
  cancel: "Cancel",
  save: "Save product",
  saving: "Saving…",
  // What stands under a field, by the code of what is wrong; the handler answers with the same.
  wrong: {
    name: "Enter a name.",
    taken: "Another product has this name. Enter a different one.",
    price: "Enter a price, 0 or more.",
  },
  notSaved: "Not saved. Check the connection and try again.",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    add: "新建商品",
    edit: "编辑商品",
    name: "名称",
    unit: "计价单位",
    units: { piece: "件", hour: "小时", box: "箱" },
    price: "价格（美元）",
    note: "说明",
    offered: "可以下单",
    cancel: "取消",
    save: "保存商品",
    saving: "正在保存…",
    wrong: {
      name: "请填写名称。",
      taken: "已有同名商品，请换一个名称。",
      price: "请填写价格，不能小于 0。",
    },
    notSaved: "没有保存，请检查网络后重试。",
  },
};

type Props = {
  /** The one to edit; none for a new one. Draw the dialog only while it is open. */
  product?: Product;
  /** Stores it. Throws an Error with a code of `wrong` for what the handler refuses. */
  save: (product: Product) => Promise<unknown>;
  close: () => void;
};

export function ProductDialog({ product = NEW, save, close }: Props) {
  const t = TEXT[useKitLocale()];
  const { draft, patch, scope } = useFormDraft(product);
  const [pressed, setPressed] = useState(false);
  const [refused, setRefused] = useState("");
  const [busy, setBusy] = useState(false);
  const name = useRef<HTMLInputElement>(null);
  const price = useRef<HTMLInputElement>(null);
  // Asks first when something typed would be lost; waits for a save under way.
  const leave = useGuardedClose(close, scope, { locked: busy });
  const units = Object.entries(t.units).map(([value, label]) => ({ value, label }));

  // Nothing is said before the first press on Save; from then on an error goes once it is mended.
  const wrongName = refused === "taken" ? "taken" : pressed && !draft.name.trim() ? "name" : null;
  const wrongPrice = pressed && draft.price === null ? "price" : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPressed(true);
    if (!draft.name.trim()) return name.current?.focus();
    if (draft.price === null) return price.current?.focus();
    setBusy(true);
    try {
      await save({ ...draft, name: draft.name.trim() });
      close();
    } catch (error) {
      setRefused(error instanceof Error ? error.message : "offline");
      setBusy(false);
      name.current?.focus();
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && leave()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{draft.id ? t.edit : t.add}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <form id="product" noValidate onSubmit={(event) => void submit(event)}>
            <FieldGroup>
              <Field data-invalid={wrongName ? true : undefined}>
                <FieldLabel htmlFor="name">{t.name}</FieldLabel>
                <Input
                  id="name"
                  ref={name}
                  readOnly={busy}
                  value={draft.name}
                  aria-invalid={wrongName !== null}
                  onChange={(event) => {
                    patch({ name: event.target.value });
                    setRefused("");
                  }}
                />
                {wrongName ? <FieldError>{t.wrong[wrongName]}</FieldError> : null}
              </Field>
              <div className="grid grid-cols-2 items-start gap-4">
                <Field data-invalid={wrongPrice ? true : undefined}>
                  <FieldLabel htmlFor="price">{t.price}</FieldLabel>
                  <NumberInput
                    min={0}
                    readOnly={busy}
                    value={draft.price}
                    onValueChange={(price) => patch({ price })}
                  >
                    <NumberInputGroup>
                      <NumberInputDecrement />
                      <NumberInputInput id="price" ref={price} aria-invalid={wrongPrice !== null} />
                      <NumberInputIncrement />
                    </NumberInputGroup>
                  </NumberInput>
                  {wrongPrice ? <FieldError>{t.wrong[wrongPrice]}</FieldError> : null}
                </Field>
                <Field>
                  <FieldLabel htmlFor="unit">{t.unit}</FieldLabel>
                  <Select
                    items={units}
                    readOnly={busy}
                    value={draft.unit}
                    onValueChange={(unit) => unit && patch({ unit })}
                  >
                    <SelectTrigger id="unit">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {units.map(({ value, label }) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="note" optional>
                  {t.note}
                </FieldLabel>
                <Textarea
                  id="note"
                  readOnly={busy}
                  value={draft.note}
                  onChange={(event) => patch({ note: event.target.value })}
                />
              </Field>
              <Field orientation="horizontal">
                <Switch
                  id="offered"
                  readOnly={busy}
                  checked={draft.offered}
                  onCheckedChange={(offered) => patch({ offered })}
                />
                <FieldLabel htmlFor="offered">{t.offered}</FieldLabel>
              </Field>
              {refused && refused !== "taken" ? <FieldError>{t.notSaved}</FieldError> : null}
            </FieldGroup>
          </form>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={leave}>
            {t.cancel}
          </Button>
          <Button type="submit" form="product" disabled={busy}>
            {busy ? t.saving : t.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Example data. Your page opens the dialog from its own rows and from the title row's button.
export function Example(props: Partial<Props>) {
  const locale = useKitLocale();
  const [open, setOpen] = useState<Product | null>(null);
  const oak: Product = {
    id: "1",
    name: locale === "zh" ? "橡木搁板" : "Oak shelf",
    unit: "piece",
    price: 128,
    note: "",
    offered: true,
  };
  return (
    <div className="flex gap-2">
      <Button onClick={() => setOpen(NEW)}>{TEXT[locale].add}</Button>
      <Button variant="outline" onClick={() => setOpen(oak)}>
        {TEXT[locale].edit}
      </Button>
      {open ? (
        <ProductDialog
          product={open}
          save={async () => {}}
          close={() => setOpen(null)}
          {...props}
        />
      ) : null}
    </div>
  );
}
