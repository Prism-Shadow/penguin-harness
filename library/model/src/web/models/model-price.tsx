/**
 * What a model costs right now, as one line: what goes in, then what comes out, per million Tokens.
 * The table's price column and the model's dialog show the same line.
 *
 * A model that makes pictures, video or speech is priced by what it makes, one that hears by what it
 * hears: the part of the table it stands in says so, and the line has the figure alone. Where a
 * price is another modality's than that, its name stands before it. A model paid by the request has
 * that one price.
 */
import type { ReactNode } from "react";
import { S } from "@prismshadow/penguin-web/internal";
import {
  cardPriceSlot,
  discountedPrice,
  isFreeModel,
  modelTags,
  type CardPriceSlot,
  type Currency,
} from "@prismshadow/penguin-web/internal";
import type { UsageRates } from "@prismshadow/penguin-core/usage-cost";
import { cardPrice, cardPriceNote, cardPriceText } from "./card-price";
import { modelKind, type ModelKind } from "./model-kinds";
import type { RowState } from "./models-page";

/** The modality a kind of model is priced by, which its heading already says. */
const PRICED_BY: Partial<Record<ModelKind, CardPriceSlot["tag"]>> = {
  image: "image",
  video: "video",
  speech: "audio",
  transcription: "audio",
};

export interface RowPrice {
  /** Input and output, or the one price of a model paid by the request. */
  billed: readonly string[];
  /** The same before anything was taken off; absent when nothing is. */
  list?: readonly string[] | undefined;
  /** What it saves, and why. */
  saving?: { label: string; title: string } | undefined;
  /** It saves by the hour, so `saving.title` says which hours. */
  byHour: boolean;
  cacheHit: string;
  /** Every bucket, for the hover note. */
  note: string;
}

/** A row's price, "free", or undefined where none is stored. */
export function rowPrice(row: RowState, currency: Currency): RowPrice | "free" | undefined {
  if (isFreeModel(row)) return "free";
  if (!row.cacheRead && !row.cacheWrite && !row.output) return undefined;
  const byHeading = PRICED_BY[modelKind(row)];
  const text = (slot: CardPriceSlot) =>
    slot.tag === byHeading ? cardPrice(slot.usd, currency) : cardPriceText(slot, currency);
  const line = (rates: UsageRates): string[] => {
    const input = cardPriceSlot(rates, "cacheWrite");
    const output = cardPriceSlot(rates, "output");
    return output.tag === "tool" && input.usd === 0 ? [text(output)] : [text(input), text(output)];
  };
  // The stored numbers are the list price.
  const list: UsageRates = {
    cacheRead: Number(row.cacheRead || "0"),
    cacheWrite: Number(row.cacheWrite || "0"),
    output: Number(row.output || "0"),
    ...row.modalityPrices,
  };
  const discount = discountedPrice(row);
  const billed = discount?.billed ?? list;
  const modalities = row.modalityPrices === undefined ? undefined : cardPriceNote(billed, currency);
  const tag = modelTags({ isDefault: false, vision: false, free: false, discount })[0];
  const [hit, miss, output] = (["cacheRead", "cacheWrite", "output"] as const).map((bucket) =>
    cardPriceText(cardPriceSlot(billed, bucket), currency),
  );
  const buckets = S.models.cardPriceTitle(hit!, miss!, output!);
  return {
    billed: line(billed),
    list: discount && line(list),
    saving: tag && { label: tag.label, title: tag.title ?? tag.label },
    byHour: discount?.peak !== undefined,
    cacheHit: hit!,
    note: modalities === undefined ? buckets : `${buckets}\n${modalities}`,
  };
}

/** The figures with a quiet stroke between them. */
export function PriceLine({ figures }: { figures: readonly string[] }) {
  return (
    <span>
      {figures[0]}
      {figures[1] !== undefined && (
        <>
          <span className="text-muted-foreground"> / </span>
          {figures[1]}
        </>
      )}
    </span>
  );
}

/** A row's price in the table: what it saves, then the line. */
export function Price({
  price,
  note,
}: {
  price: RowPrice | "free" | undefined;
  /** Words with a hover note (model-table.tsx). */
  note: (text: string, body: ReactNode, className?: string) => ReactNode;
}) {
  if (price === "free") return S.models.freeBadge;
  if (price === undefined) {
    return (
      <span className="text-muted-foreground">
        <span aria-hidden>–</span>
        <span className="sr-only">{S.models.priceUnknown}</span>
      </span>
    );
  }
  return (
    <span className="flex items-baseline justify-end gap-2.5">
      {price.saving && <Saving {...price.saving} note={note} />}
      {note(price.note, <PriceLine figures={price.billed} />)}
    </span>
  );
}

function Saving({
  label,
  title,
  note,
}: NonNullable<RowPrice["saving"]> & { note: Parameters<typeof Price>[0]["note"] }) {
  return note(title, label, SAVING);
}

/** The one coloured word of a price. */
export const SAVING = "text-xs font-medium text-success-ink";
