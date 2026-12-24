/**
 * What an Agent may do, as a list: a row for each permission, a column for each default, and in
 * each cell a check, a cross, or the words that it asks first. With `onPick` the columns' heads are
 * one radio group, and a click anywhere in a column takes it. Where the columns have no room, the
 * defaults stand on top as the choice and the list shows the chosen one alone.
 */
import { useId, type ComponentType, type ReactNode } from "react";
import {
  CheckIcon,
  FolderIcon,
  GlobeIcon,
  PencilLineIcon,
  ServerIcon,
  SquareTerminalIcon,
  XIcon,
} from "kubai-icons-react/line";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
  RadioGroup,
  RadioGroupItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from "@prismshadow/penguin-kit";
import type { RowIcon } from "../../settings-kit";
import { permissionKeys, type Answer, type PermissionKey, type Permissions } from "./permissions";
import { T } from "./strings";

const ICON: Readonly<Record<PermissionKey, RowIcon>> = {
  readWorkspace: FolderIcon,
  changeWorkspace: PencilLineIcon,
  readComputer: FolderIcon,
  changeComputer: PencilLineIcon,
  online: GlobeIcon,
  local: ServerIcon,
  run: SquareTerminalIcon,
};

export interface Column {
  id: string;
  name: string;
  /** A quieter word under the name: that it is the recommended one, why it can't be chosen. */
  note?: string | undefined;
  may: Permissions;
  disabled?: boolean;
}

/** More columns than this never stand side by side. */
const MOST = 5;

function AnswerMark({ answer }: { answer: Answer }) {
  if (answer === "ask") return <span className="text-sm">{T.asks}</span>;
  const Icon: ComponentType<{ size: number; strokeWidth: number; trigger: "none" }> =
    answer === "yes" ? CheckIcon : XIcon;
  return (
    <span
      className={cn(
        "inline-flex align-middle",
        answer === "yes" ? "text-success" : "text-muted-foreground",
      )}
    >
      <span aria-hidden>
        <Icon size={20} strokeWidth={2} trigger="none" />
      </span>
      <span className="sr-only">{answer === "yes" ? T.yes : T.no}</span>
    </span>
  );
}

function Rows({
  columns,
  cell,
}: {
  columns: readonly Column[];
  cell: (column: Column, mark: ReactNode, last: boolean) => ReactNode;
}) {
  const keys = permissionKeys(columns.map((c) => c.may));
  return (
    <TableBody>
      {keys.map((key, i) => {
        const Icon = ICON[key];
        return (
          <TableRow key={key} className="hover:bg-transparent">
            <th scope="row" className="py-2.5 pe-3 text-start align-middle text-sm font-normal">
              <span className="flex items-center gap-3">
                <Icon
                  aria-hidden
                  size={18}
                  strokeWidth={1.75}
                  trigger="none"
                  className="shrink-0 text-muted-foreground"
                />
                <span className="min-w-0 text-pretty">{T.may[key]}</span>
              </span>
            </th>
            {columns.map((column) =>
              cell(column, <AnswerMark answer={column.may[key]} />, i === keys.length - 1),
            )}
          </TableRow>
        );
      })}
    </TableBody>
  );
}

export function PermissionList({
  columns,
  chosen,
  labelledBy,
  onPick,
}: {
  columns: readonly Column[];
  /** The id of the column in use. */
  chosen: string;
  /** The id of the text that names the choice. */
  labelledBy: string;
  /** Left out for someone who can't choose: `columns` is then the one that holds for them. */
  onPick?: ((id: string) => void) | undefined;
}) {
  const id = useId();
  const one = columns.filter((c) => c.id === chosen);

  /** One default's list: all a narrow page, or someone who can't choose, sees of the table. */
  const single = (
    <Table aria-labelledby={labelledBy}>
      <TableHeader className={onPick === undefined ? undefined : "sr-only"}>
        <TableRow className="hover:bg-transparent">
          <TableHead scope="col" className="ps-0 font-normal text-muted-foreground">
            {T.permission}
          </TableHead>
          <TableHead scope="col" className="w-px pe-0 text-end break-keep whitespace-normal">
            {one[0]?.name}
          </TableHead>
        </TableRow>
      </TableHeader>
      <Rows
        columns={one}
        cell={(column, mark) => (
          <TableCell key={column.id} className="w-20 pe-0 text-end">
            {mark}
          </TableCell>
        )}
      />
    </Table>
  );
  if (onPick === undefined) return single;

  const beside = columns.length <= MOST;
  return (
    <>
      {beside && (
        <RadioGroup
          aria-labelledby={labelledBy}
          value={chosen}
          onValueChange={(next) => onPick(next as string)}
          className="hidden @lg:block"
        >
          <Table aria-labelledby={labelledBy} className="table-fixed">
            <TableHeader>
              <TableRow className="border-0 hover:bg-transparent">
                <TableHead scope="col" className="w-1/3 ps-0 align-bottom @2xl:w-2/5">
                  <span className="sr-only">{T.permission}</span>
                </TableHead>
                {columns.map((column) => (
                  // ui-allow hand-frame: the chosen column, from its head to its last cell
                  <TableHead
                    key={column.id}
                    scope="col"
                    className={cn(
                      "h-auto rounded-t-lg p-0 align-top whitespace-normal",
                      column.id === chosen && "bg-foreground/5",
                    )}
                  >
                    <label
                      htmlFor={`${id}-${column.id}`}
                      className={cn(
                        "flex flex-col items-center gap-1.5 px-1 pt-3 pb-2 text-center text-sm",
                        column.disabled === true ? "text-muted-foreground" : "text-foreground",
                        column.id === chosen ? "font-medium" : "font-normal",
                      )}
                    >
                      <RadioGroupItem
                        id={`${id}-${column.id}`}
                        value={column.id}
                        disabled={column.disabled ?? false}
                        aria-labelledby={`${id}-${column.id}-name`}
                        aria-describedby={
                          column.note === undefined ? undefined : `${id}-${column.id}-note`
                        }
                      />
                      <span id={`${id}-${column.id}-name`} className="text-pretty">
                        {column.name}
                      </span>
                      {column.note !== undefined && (
                        <span
                          id={`${id}-${column.id}-note`}
                          className="text-xs font-normal text-balance text-muted-foreground"
                        >
                          {column.note}
                        </span>
                      )}
                    </label>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <Rows
              columns={columns}
              cell={(column, mark, last) => (
                // ui-allow hand-frame: the chosen column, from its head to its last cell
                <TableCell
                  key={column.id}
                  className={cn(
                    "relative text-center",
                    column.id === chosen && "bg-foreground/5",
                    last && "rounded-b-lg",
                  )}
                >
                  {mark}
                  {/* The whole column is the radio's label, so a click anywhere in it chooses. */}
                  {column.disabled !== true && (
                    <label
                      aria-hidden
                      htmlFor={`${id}-${column.id}`}
                      className="absolute inset-0"
                    />
                  )}
                </TableCell>
              )}
            />
          </Table>
        </RadioGroup>
      )}
      <div className={cn("flex flex-col gap-3", beside && "@lg:hidden")}>
        <RadioGroup
          aria-labelledby={labelledBy}
          value={chosen}
          onValueChange={(next) => onPick(next as string)}
          className="gap-2 @xs:grid-cols-2"
        >
          {columns.map((column) => (
            <FieldLabel key={column.id} htmlFor={`${id}-one-${column.id}`}>
              <Field orientation="horizontal" data-disabled={column.disabled || undefined}>
                <RadioGroupItem
                  id={`${id}-one-${column.id}`}
                  value={column.id}
                  disabled={column.disabled ?? false}
                />
                <FieldContent>
                  <FieldTitle className="font-normal">{column.name}</FieldTitle>
                  {column.note !== undefined && <FieldDescription>{column.note}</FieldDescription>}
                </FieldContent>
              </Field>
            </FieldLabel>
          ))}
        </RadioGroup>
        {single}
      </div>
    </>
  );
}
