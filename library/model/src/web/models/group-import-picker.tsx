/**
 * The add-group import's pick list: the models an endpoint serves, one id per row with a
 * checkbox, so only the ticked ones are imported. It sits in the dialog's body under the
 * endpoint fields; the dialog owns the ticks and commits them with its Import button, so a tick
 * here writes nothing.
 *
 * Above the rows: the title, how many are ticked out of how many listed, and Select all /
 * Select none. A long listing adds a filter box (by id, case-insensitive), and the two bulk
 * actions act on the rows the filter leaves on screen — with a query typed, that is the only
 * reading that matches what the user sees. Filtering never changes a tick: a row it hides keeps
 * its state, and the count and the Import button go on counting it.
 *
 * The rows are kit `Item`s, each a `Checkbox` and its label, in one framed list of a capped height
 * that scrolls, so a listing of hundreds keeps the fields above it and the dialog's footer
 * where they are. A row is one line, its maker's mark before the id: an id too long for it is cut
 * in the middle, and shows whole on hover.
 */
import { useId, useState } from "react";
import {
  Button,
  Checkbox,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Item,
  ItemContent,
  ItemGroup,
  SearchInput,
  Truncate,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { ModelMark } from "../brand-mark";

/** From this many listed models on, a filter box stands above the rows. */
const FILTER_FROM = 11;

export function ImportPickList({
  ids,
  picked,
  onChange,
  disabled,
}: {
  /** The ids on offer, in the endpoint's order (see pickableModelIds). */
  ids: readonly string[];
  /** The ticked ids. */
  picked: ReadonlySet<string>;
  /** Every change, as the whole new set of ticked ids. */
  onChange: (picked: Set<string>) => void;
  /** While the import runs: nothing can be ticked or unticked. */
  disabled: boolean;
}) {
  const rowId = useId();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = needle === "" ? ids : ids.filter((id) => id.toLowerCase().includes(needle));

  const setShown = (on: boolean) => {
    const next = new Set(picked);
    for (const id of shown) {
      if (on) next.add(id);
      else next.delete(id);
    }
    onChange(next);
  };
  const setOne = (id: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(id);
    else next.delete(id);
    onChange(next);
  };

  return (
    // A fieldset is as wide as its longest row unless told otherwise.
    <FieldSet className="min-w-0 gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <FieldLegend variant="label" className="mb-0 flex items-baseline gap-2">
          {S.models.groupImportPickTitle}
          <span className="font-normal text-muted-foreground tabular-nums">
            {S.models.groupImportPickCount(picked.size, ids.length)}
          </span>
        </FieldLegend>
        <span className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled || shown.length === 0}
            onClick={() => setShown(true)}
          >
            {S.models.groupImportSelectAll}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled || shown.length === 0}
            onClick={() => setShown(false)}
          >
            {S.models.groupImportSelectNone}
          </Button>
        </span>
      </div>
      {ids.length >= FILTER_FROM && (
        <SearchInput
          value={query}
          onValueChange={setQuery}
          placeholder={S.models.groupImportFilter}
          aria-label={S.models.groupImportFilter}
        />
      )}
      {shown.length === 0 ? (
        <p className="text-muted-foreground">{S.models.noSearchResults}</p>
      ) : (
        <ItemGroup variant="outline" className="max-h-64">
          {shown.map((id, i) => (
            <Item key={id} size="xs" data-pick-row={id}>
              <Checkbox
                id={`${rowId}-${i}`}
                // The cut text is two boxes, which a screen reader would join with a space.
                aria-label={id}
                checked={picked.has(id)}
                disabled={disabled}
                onCheckedChange={(on) => setOne(id, on)}
              />
              <ItemContent>
                <FieldLabel
                  htmlFor={`${rowId}-${i}`}
                  className="w-full min-w-0 font-mono font-normal"
                >
                  <ModelMark provider="" modelId={id} name={id} />
                  {/* Room for a version and a size before "-instruct": "3.1-8b-instruct". */}
                  <Truncate position="middle" tail={18} className="flex-1">
                    {id}
                  </Truncate>
                </FieldLabel>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      )}
    </FieldSet>
  );
}
