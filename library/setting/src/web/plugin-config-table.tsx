/**
 * A settings group's `table` field (the Sandbox card's presets). The layout is fixed: every `enum`
 * column gets the same width, a pin, the handle and the "…" menu get just their control, and the
 * name takes the rest and wraps. On a screen too narrow for that the box scrolls sideways. The
 * settings row above names the table; a header's "?" says what its column means.
 *
 * In an `extensible` table a row is moved by its handle: a drag lifts it, shows a line where it will
 * land and reorders once, on the drop; Esc puts it back, and the arrow keys move a focused one.
 */
import { useEffect, useRef, useState } from "react";
import type {
  PluginConfigEntry,
  PluginConfigField,
  PluginConfigTableColumn,
} from "@prismshadow/penguin-library-plugin/types";
import {
  Button,
  FieldError,
  InfoPopover,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from "@prismshadow/penguin-kit";
import { PlusIcon } from "lucide-react";
import { S, type Locale } from "@prismshadow/penguin-web/internal";
import type { TableDraft } from "./plugin-config-draft";
import { Cell, rowHelp, type DrawnRow } from "./plugin-config-field-cell";
import { pluginWords } from "./plugin-config-parts";
import { RowMenu, rowActions } from "./plugin-config-row-menu";
import { RowGrip } from "./plugin-config-table-cells";

/** The column a row is named by: its text is the row's name, followed by the row's marks. */
const NAME_COLUMN = "name";

const WIDTH = {
  enum: "w-25",
  icon: "w-7",
  boolean: "w-13",
} as const;
/** Name floor (7.75rem) + three choice columns + three icon columns. */
const TABLE_MIN = "min-w-127";

const TH =
  "h-auto px-1 py-2 text-start text-xs font-medium whitespace-normal text-muted-foreground";

/** A header's title and its "?" — the title is the "?"'s anchor, so they share one element. */
function HeaderTitle({ title, info }: { title: string; info: string | undefined }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {title}
      {info !== undefined && <InfoPopover subject={title}>{info}</InfoPopover>}
    </span>
  );
}

/** One drawn column: a field column, an extensible table's handle, or the row's "…" menu. */
type Slot = PluginConfigTableColumn | "move" | "more";

/** A drag in progress. Nothing is reordered until the drop. */
interface Drag {
  id: string;
  startY: number;
  /** How far the pointer has moved. */
  dy: number;
  /** The other rows' vertical midpoints, measured once when the drag starts. */
  mids: number[];
  /** The dragged row's own midpoint at the start. */
  mid: number;
  /** Where it would land: an index into the order without it. */
  target: number;
}

/** A fresh id for an added row: lower-case, never a declared one. */
const newRowId = () => `added-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function ConfigTable({
  entry,
  name,
  field,
  table,
  onChange,
  choice,
  onChoice,
  errors,
  disabled,
  locale,
}: {
  entry: PluginConfigEntry;
  name: string;
  field: PluginConfigField;
  table: TableDraft;
  onChange: (next: TableDraft) => void;
  /** The row the table's single choice (`rowChoice`) holds, as drafted. */
  choice?: unknown;
  onChoice?: (row: string) => void;
  /** The refused cells' messages, listed under the table. */
  errors: string[];
  disabled: boolean;
  locale: Locale;
}) {
  const say = pluginWords(locale);
  const described = (d: { description?: string; descriptionZh?: string }) =>
    say(d.description, d.descriptionZh);
  const { rowChoice, pin, columnGroup, extensible } = field;

  // The handle and the "…" menu come last, inside the column group when it ends the columns.
  const fields = field.columns ?? [];
  const slots: Slot[] = [...fields];
  if (extensible !== undefined) slots.push("move");
  if (extensible !== undefined || rowChoice !== undefined) slots.push("more");
  const slotKey = (slot: Slot) => (typeof slot === "string" ? slot : slot.name);
  const isIcon = (slot: Slot) => typeof slot === "string" || pin?.column === slot.name;
  const inGroup = (column: PluginConfigTableColumn | undefined) =>
    column !== undefined && columnGroup?.columns.includes(column.name) === true;
  const grouped = (slot: Slot) => inGroup(typeof slot === "string" ? fields.at(-1) : slot);
  const widthOf = (slot: Slot) =>
    typeof slot === "string" || isIcon(slot)
      ? WIDTH.icon
      : slot.type === "string"
        ? ""
        : WIDTH[slot.type];

  const declared = new Map((field.rows ?? []).map((r) => [r.id, r]));
  const rows: DrawnRow[] = table.order.flatMap((id): DrawnRow[] => {
    const row = declared.get(id);
    if (row !== undefined) return [{ id, declared: row, cells: table.rows[id] ?? {} }];
    const added = table.added[id];
    return added !== undefined ? [{ id, cells: added }] : [];
  });
  const rowName = (row: DrawnRow) => {
    const typed = row.cells[NAME_COLUMN];
    if (typeof typed === "string" && typed !== "") return typed;
    return row.declared !== undefined
      ? say(
          String(row.declared.values[NAME_COLUMN] ?? row.id),
          row.declared.valuesZh?.[NAME_COLUMN],
        )
      : row.id;
  };
  /** What a row is for, behind the "?" after its name: one line, or a line per choice. */
  const helpOf = (row: DrawnRow) => {
    const help = rowHelp(fields, row, say);
    return Array.isArray(help)
      ? help.map((line, i) => (
          <span key={i} className="block">
            {line}
          </span>
        ))
      : help;
  };

  const setCell = (row: DrawnRow, column: string, value: string | boolean) =>
    onChange(
      row.declared !== undefined
        ? { ...table, rows: { ...table.rows, [row.id]: { ...row.cells, [column]: value } } }
        : { ...table, added: { ...table.added, [row.id]: { ...row.cells, [column]: value } } },
    );
  /** Puts a row at `index` of the order without it. */
  const placeAt = (id: string, index: number) => {
    const rest = table.order.filter((x) => x !== id);
    const at = Math.max(0, Math.min(rest.length, index));
    if (table.order.indexOf(id) === at) return;
    rest.splice(at, 0, id);
    onChange({ ...table, order: rest });
  };
  const remove = (row: DrawnRow) => {
    const { [row.id]: _gone, ...added } = table.added;
    onChange({ ...table, added, order: table.order.filter((x) => x !== row.id) });
  };
  const add = () => {
    if (extensible === undefined) return;
    const id = newRowId();
    const values = Object.fromEntries(
      fields.map((c) => [
        c.name,
        c.type === "string"
          ? say(String(extensible.values[c.name] ?? ""), extensible.valuesZh?.[c.name])
          : extensible.values[c.name]!,
      ]),
    );
    onChange({ ...table, added: { ...table.added, [id]: values }, order: [...table.order, id] });
  };

  // A handle that moved its row by keyboard keeps the focus after the rows are drawn anew.
  const rowEls = useRef(new Map<string, HTMLTableRowElement>());
  const grips = useRef(new Map<string, HTMLButtonElement>());
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (refocus.current === null) return;
    grips.current.get(refocus.current)?.focus();
    refocus.current = null;
  });
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const midOf = (id: string) => {
    const box = rowEls.current.get(id)?.getBoundingClientRect();
    return box === undefined ? 0 : box.top + box.height / 2;
  };
  const startDrag = (id: string, clientY: number) => {
    const others = table.order.filter((x) => x !== id);
    setDrag({
      id,
      startY: clientY,
      dy: 0,
      mids: others.map(midOf),
      mid: midOf(id),
      target: table.order.indexOf(id),
    });
  };
  const moveDrag = (clientY: number) => {
    const d = dragRef.current;
    if (d === null) return;
    const dy = clientY - d.startY;
    const target = d.mids.filter((m) => m < d.mid + dy).length;
    setDrag({ ...d, dy, target });
  };
  const endDrag = (commit: boolean) => {
    const d = dragRef.current;
    setDrag(null);
    if (commit && d !== null) placeAt(d.id, d.target);
  };
  useEffect(() => {
    if (drag === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      endDrag(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
  // The drop line: on top of the row the dragged one would land before, or under the last.
  const others = drag === null ? [] : table.order.filter((x) => x !== drag.id);
  const dropBefore = drag === null ? null : others[drag.target];

  return (
    <div className="flex flex-col gap-1.5">
      <Table className={`w-full ${TABLE_MIN} table-fixed border-collapse text-sm`}>
        <colgroup>
          {slots.map((slot) => (
            <col key={slotKey(slot)} className={widthOf(slot)} />
          ))}
        </colgroup>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {slots.map((slot, i) => {
              if (columnGroup !== undefined && grouped(slot)) {
                // The group's header stands once, over its first column, spanning them all.
                if (slots.findIndex(grouped) !== i) return null;
                return (
                  <TableHead
                    key="group"
                    scope="colgroup"
                    colSpan={slots.filter(grouped).length}
                    className={`${TH} text-center`}
                  >
                    <HeaderTitle
                      title={say(columnGroup.title, columnGroup.titleZh)}
                      info={described(columnGroup)}
                    />
                  </TableHead>
                );
              }
              if (typeof slot === "string")
                return <TableHead key={slot} aria-hidden className={TH} />;
              return (
                <TableHead
                  key={slot.name}
                  scope="col"
                  className={cn(TH, isIcon(slot) && "text-center")}
                >
                  <HeaderTitle title={say(slot.title, slot.titleZh)} info={described(slot)} />
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const rowLabel = rowName(row);
            const chosen = choice === row.id;
            return (
              <TableRow
                key={row.id}
                ref={(el) => {
                  if (el === null) rowEls.current.delete(row.id);
                  else rowEls.current.set(row.id, el);
                }}
                dragBy={drag?.id === row.id ? drag.dy : undefined}
                drop={
                  row.id === dropBefore
                    ? "before"
                    : dropBefore === undefined && row.id === others.at(-1)
                      ? "after"
                      : undefined
                }
              >
                {slots.map((slot) => {
                  if (slot === "move") {
                    return (
                      <TableCell key="move" className="px-0.5 py-1.5 text-center align-middle">
                        <RowGrip
                          row={rowLabel}
                          disabled={disabled}
                          gripRef={(el) => {
                            if (el === null) grips.current.delete(row.id);
                            else grips.current.set(row.id, el);
                          }}
                          onStep={(by) => {
                            refocus.current = row.id;
                            placeAt(row.id, table.order.indexOf(row.id) + by);
                          }}
                          onDragStart={(y) => startDrag(row.id, y)}
                          onDragMove={moveDrag}
                          onDragEnd={endDrag}
                        />
                      </TableCell>
                    );
                  }
                  if (slot === "more") {
                    // The cell stays on a row with nothing to offer, empty, so the icons line up.
                    return (
                      <TableCell key="more" className="px-0.5 py-1.5 text-center align-middle">
                        <RowMenu
                          row={rowLabel}
                          disabled={disabled}
                          actions={rowActions({
                            chosen,
                            canChoose: rowChoice !== undefined,
                            added: extensible !== undefined && row.declared === undefined,
                            onChoose: () => onChoice?.(row.id),
                            onDelete: () => remove(row),
                          })}
                        />
                      </TableCell>
                    );
                  }
                  return (
                    <Cell
                      key={slot.name}
                      entry={entry}
                      name={name}
                      column={slot}
                      row={row}
                      rowName={rowLabel}
                      pinned={pin?.column === slot.name ? pin : undefined}
                      marks={
                        slot.name === NAME_COLUMN
                          ? {
                              marker:
                                chosen && rowChoice !== undefined
                                  ? S.settings.pluginTableChosenMarker(
                                      say(rowChoice.title, rowChoice.titleZh),
                                    )
                                  : undefined,
                              help: helpOf(row),
                            }
                          : undefined
                      }
                      localized={say}
                      disabled={disabled}
                      onCell={(value) => setCell(row, slot.name, value)}
                    />
                  );
                })}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {extensible !== undefined && (
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={add}
          className="self-start"
        >
          <PlusIcon />
          {extensible.add !== undefined
            ? say(extensible.add, extensible.addZh)
            : S.settings.pluginTableAdd}
        </Button>
      )}
      {errors.map((text, i) => (
        <FieldError key={i}>{text}</FieldError>
      ))}
    </div>
  );
}
