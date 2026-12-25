/**
 * What a model costs right now, as one line: what goes in, then what comes out, per million Tokens.
 * The table's price column and the model's dialog show the same line.
 *
 * A model that makes pictures, video or speech is priced by what it makes, one that hears by what it
 * hears: the part of the table it stands in says so, and the line has the figure alone. Where a
 * price is another modality's than that, its name stands before it.
 *
 * A side that costs nothing is left out, so a model paid by the request, or by what goes in alone,
 * has one price. One billed by the character or byte, the hour of audio or the picture says so after it.
 */
import type { ReactNode } from "react";
import { S } from "@prismshadow/penguin-web/internal";
import {
  cardPriceSlot,
  discountedPrice,
  isFreeModel,
  modelTags,
  offPeakScheduleOf,
  peakWindows,
  type CardPriceSlot,
  type Currency,
} from "@prismshadow/penguin-web/internal";
import type { UsageRates } from "@prismshadow/penguin-core/usage-cost";
import { catalogEntryFor } from "../../model-catalog/index";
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

/** How much of the stored price, per million Tokens, one printed unit is (ModelCatalogEntry.billedBy). */
const PER_UNIT = {
  /** A million of either. */
  character: 1,
  byte: 1,
  /** An hour of audio. */
  second: 3600 / 1e6,
  /** A picture. */
  image: 1000 / 1e6,
} as const;

export interface RowPrice {
  /** Input and output, or the one side that costs something. */
  billed: readonly string[];
  /** The same before anything was taken off; absent when nothing is. */
  list?: readonly string[] | undefined;
  /** What it saves, and why. */
  saving?: { label: string; title: string } | undefined;
  /** The price is per million Tokens, as the column's head says, and not in a unit of its own. */
  byToken: boolean;
  /** What the off-peak hours save and when they are, also while they aren't. */
  hours?: string | undefined;
  cacheHit: string;
  /** Every bucket and the off-peak hours, for the hover note; absent where the line says it all. */
  note?: string | undefined;
}

/** A row's price, "free", or undefined where none is stored. */
export function rowPrice(row: RowState, currency: Currency): RowPrice | "free" | undefined {
  if (isFreeModel(row)) return "free";
  if (!row.cacheRead && !row.cacheWrite && !row.output) return undefined;
  const byHeading = PRICED_BY[modelKind(row)];
  const text = (slot: CardPriceSlot) =>
    slot.tag === byHeading ? cardPrice(slot.usd, currency) : cardPriceText(slot, currency);
  const unit = catalogEntryFor(row.provider, row.modelId)?.billedBy;
  const line = (rates: UsageRates): string[] => {
    const input = cardPriceSlot(rates, "cacheWrite");
    const output = cardPriceSlot(rates, "output");
    if (unit !== undefined) {
      const usd = (unit === "image" ? output : input).usd * PER_UNIT[unit];
      return [`${cardPrice(usd, currency)}${S.models.priceUnits[unit]}`];
    }
    const charged = [input, output].filter((slot) => slot.usd !== 0);
    return (charged.length === 1 ? charged : [input, output]).map(text);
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
  const schedule = offPeakScheduleOf(row);
  const hours =
    schedule && S.models.offPeakTitle(Math.round(schedule.rate * 100), peakWindows(schedule));
  const charged = line(billed);
  const byToken = unit === undefined && !charged[0]!.endsWith(S.models.priceUnitPerCall);
  const note = [
    byToken && S.models.cardPriceTitle(hit!, miss!, output!),
    byToken && modalities,
    hours,
  ].filter(Boolean);
  return {
    billed: charged,
    list: discount && line(list),
    saving: tag && { label: tag.label, title: tag.title ?? tag.label },
    byToken,
    hours,
    cacheHit: hit!,
    note: note.length > 0 ? note.join("\n") : undefined,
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
      {price.note === undefined ? (
        <PriceLine figures={price.billed} />
      ) : (
        note(price.note, <PriceLine figures={price.billed} />)
      )}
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
