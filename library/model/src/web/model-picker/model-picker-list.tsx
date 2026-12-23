/**
 * The model picker's list: one listbox of lines at fixed heights (model-picker-logic.ts lays them
 * out in spacing units), of which only the ones in sight are in the document, so a Project with
 * four hundred models opens and scrolls like one with four.
 *
 * The highlighted line, once someone has moved to it, is explained by one hint beside the popup
 * after a short rest: the whole name, the provider, the upstream id, and what its icons and small
 * words stand for. Nothing cut in the list is without it; under a finger a long press shows it.
 */
import {
  memo,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import {
  ChevronLeftIcon,
  CheckIcon,
  ChevronRightIcon,
  ImageIcon,
  KeyRoundIcon,
  XIcon,
  ZapIcon,
} from "lucide-react";
import type { ModelInfo, ModelRefDto } from "@prismshadow/penguin-server/api";
import {
  Badge,
  Button,
  Tooltip,
  TooltipContent,
  cn,
  useScrollFade,
} from "@prismshadow/penguin-kit";
import {
  S,
  hasConfiguredKey,
  sameModelRef,
  type ModelTag,
} from "@prismshadow/penguin-web/internal";
import { ModelMark } from "../brand-mark";
import {
  canPick,
  inSight,
  layOut,
  modelLabel,
  pickerRowTags,
  queryWords,
  sharedNames,
  type PickerItem,
} from "./model-picker-logic";
import type { ModelPicker } from "./use-model-picker";

/** The tile a mark stands on, in the list and on the left side. */
export const MARK_TILE = "size-4.5 rounded-[22%] bg-foreground/6 [&_svg]:size-3!";

export interface PickerListHandle {
  /** How many lines a page holds. */
  page: () => number;
  /** Brings a line into view by as little as it takes: the keyboard's way to move the highlight. */
  show: (index: number) => void;
}

/** How long the highlight rests on a line before the hint explains it, and after one was explained. */
const HINT_DELAY = 500;
const NEXT_HINT_DELAY = 100;

export function PickerList({
  ref,
  id,
  picker,
  row,
  sheet,
  value,
  defaultModel,
  clearLabel,
  held,
  onChoose,
  onSetKey,
  className,
}: {
  ref: Ref<PickerListHandle>;
  id: string;
  picker: ModelPicker;
  /** A line's height in spacing units. */
  row: number;
  sheet: boolean;
  value: ModelRefDto | null;
  defaultModel?: ModelRefDto;
  clearLabel: string;
  held: boolean;
  onChoose: (index: number) => void;
  /** Leads to where a provider's key is set; absent where leaving would lose something. */
  onSetKey?: (provider: string) => void;
  className?: string;
}) {
  const { items, active, reveal, query, searching } = picker;
  const scroller = useScrollFade<HTMLDivElement>("y");
  const sized = useRef<HTMLDivElement>(null);
  const { tops, heights, height } = useMemo(() => layOut(items, row), [items, row]);
  const shared = useMemo(() => sharedNames(items), [items]);
  const words = useMemo(() => queryWords(query), [query]);
  const columns = useMemo(() => {
    const models = items.flatMap((i) => (i.kind === "model" ? [i.model] : []));
    return {
      key: models.some((m) => !hasConfiguredKey(m)),
    };
  }, [items]);

  /**
   * The list as it is drawn, in pixels: one spacing unit (0 while it has no size), its own height
   * and how far it is scrolled. Kept, so that an arrow key does not make the browser lay out the
   * page once more to answer.
   */
  const drawn = useRef({ unit: 0, room: 0, at: 0 });
  /** Where the list was last put; anywhere else, someone has scrolled it. */
  const put = useRef(0);
  const read = () => {
    const el = scroller.current;
    if (!el) return;
    const tall = sized.current?.offsetHeight ?? 0;
    drawn.current = {
      unit: height > 0 ? tall / height : drawn.current.unit,
      room: el.clientHeight,
      at: el.scrollTop,
    };
  };

  // The lines in sight. Before the list has a size, the ones about the highlight.
  const around = (index: number): [number, number] => [
    Math.max(0, index - 14),
    Math.min(items.length - 1, Math.max(index, 0) + 14),
  ];
  const [sight, setSight] = useState<[number, number]>(() => around(active));
  const look = (highlight = active) => {
    const { unit, room, at } = drawn.current;
    const next = unit === 0 ? around(highlight) : inSight(tops, at / unit, (at + room) / unit);
    if (next[0] !== sight[0] || next[1] !== sight[1]) setSight(next);
  };

  /**
   * Brings a line into view: in the middle on opening and for another provider, by as little as it
   * takes under the arrow keys, with the next line in sight too so the fade never covers it.
   */
  const bring = (index: number, how: "center" | "nearest" | "top") => {
    const el = scroller.current;
    const { unit, room, at } = drawn.current;
    if (!el) return;
    let to = 0;
    if (how !== "top" && index >= 0) {
      const top = tops[index]! * unit;
      const tall = heights[index]! * unit;
      // The heading over a group's first line comes along with it.
      const before = index > 0 ? tops[index - 1]! * unit : 0;
      to =
        how === "center"
          ? Math.max(0, top + tall / 2 - room / 2)
          : Math.max(top + 2 * tall - room, Math.min(at, before));
    }
    if (to !== at) {
      el.scrollTop = to;
      drawn.current.at = el.scrollTop;
    }
    put.current = drawn.current.at;
  };

  // Only when asked to: the pointer moves the highlight, and a refreshed model table changes the
  // lines, without moving the list.
  useLayoutEffect(() => {
    if (drawn.current.unit === 0) read();
    bring(active, reveal.how);
    look();
  }, [reveal]);
  useLayoutEffect(() => look(), [items]);

  // The popup gets its height, and its foot its rows, after the list is there: until someone scrolls
  // it, the highlight comes back into view with every size the list takes.
  const resized = useRef(() => {});
  useLayoutEffect(() => {
    resized.current = () => {
      read();
      if (Math.abs(drawn.current.at - put.current) < 1) {
        bring(active, picker.moved ? "nearest" : reveal.how);
      }
      flushSync(() => look());
    };
  });
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => resized.current());
    observer.observe(scroller.current!);
    observer.observe(sized.current!);
    return () => observer.disconnect();
  }, []);

  useImperativeHandle(ref, () => ({
    page: () => {
      const { unit, room } = drawn.current;
      return unit > 0 ? Math.max(1, Math.floor(room / unit / row) - 1) : 1;
    },
    show: (index) => {
      bring(index, "nearest");
      look(index);
    },
  }));

  /* The hint. */
  const [hint, setHint] = useState<string | null>(null);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** A long press has shown the hint: the click that ends it chooses nothing. */
  const pressed = useRef(false);
  const quiet = () => {
    clearTimeout(rest.current);
    setHint(null);
  };
  const explained = items[active];
  const activeKey = picker.moved && explained?.kind === "model" ? explained.key : null;
  /** Explains the highlighted line once it has rested, as long as it is in sight. */
  const explain = (delay = HINT_DELAY) => {
    if (activeKey === null) return;
    rest.current = setTimeout(() => {
      const box = scroller.current?.getBoundingClientRect();
      const at = document.getElementById(`${id}-${active}`)?.getBoundingClientRect();
      if (box && at && at.top >= box.top - 1 && at.bottom <= box.bottom + 1) setHint(activeKey);
    }, delay);
  };
  useEffect(() => {
    clearTimeout(rest.current);
    if (activeKey === null) {
      setHint(null);
      return;
    }
    // Once a line is explained the next ones are soon after, as the hints of a toolbar are; a key
    // held down draws none.
    explain(hint === null ? HINT_DELAY : NEXT_HINT_DELAY);
    return () => clearTimeout(rest.current);
  }, [activeKey]);

  const indexAt = (target: EventTarget): number => {
    const line = target instanceof Element ? target.closest<HTMLElement>("[data-index]") : null;
    return line ? Number(line.dataset.index) : -1;
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    if (e.pointerType === "touch") return;
    const at = indexAt(e.target);
    if (at >= 0 && (at !== active || !picker.moved)) picker.setActive(at);
  };

  const first = Math.min(sight[0], items.length);
  const visible = items.slice(first, sight[1] + 1).map((item, i) => [first + i, item] as const);
  // The highlight stays in the document when it is scrolled away: the search box names it.
  const highlighted = items[active];
  if (highlighted !== undefined && active < first) visible.unshift([active, highlighted]);
  else if (highlighted !== undefined && active > sight[1]) visible.push([active, highlighted]);
  const places = useMemo(() => {
    let n = 0;
    return items.map((item) => (canPick(item) ? ++n : n));
  }, [items]);
  const line = (index: number) => ({
    top: `calc(var(--spacing) * ${tops[index]!})`,
    height: `calc(var(--spacing) * ${heights[index]!})`,
  });
  const hinted =
    hint !== null && explained?.kind === "model" && explained.key === hint ? explained : null;
  return (
    <div
      ref={scroller}
      // The hint beside the popup says what is cut; the app's own hint for cut text stays away.
      data-tooltip-owned=""
      onScroll={(e) => {
        quiet();
        explain();
        drawn.current.at = e.currentTarget.scrollTop;
        // In the frame that scrolls, so no line comes late.
        flushSync(() => look());
      }}
      onPointerMove={onPointerMove}
      onPointerLeave={quiet}
      className={cn(
        "@container/list min-h-0 overflow-y-auto overscroll-contain p-1.5 [--scroll-fade-size:--spacing(6)] scroll-fade-y",
        className,
      )}
    >
      {!items.some((i) => i.kind === "model") && (
        <p className="px-2.5 py-4 text-center text-sm text-muted-foreground">
          {searching ? S.models.noSearchResults : S.models.empty}
        </p>
      )}
      <div ref={sized} className="relative" style={{ height: `calc(var(--spacing) * ${height})` }}>
        {visible.map(([index, item]) =>
          item.kind === "heading" ? (
            <div
              key={item.key}
              style={line(index)}
              className="absolute inset-x-0 flex items-end gap-2 px-2.5 pb-1 text-xs font-medium text-muted-foreground"
            >
              <span className="min-w-0 truncate">{item.label}</span>
              {item.setup !== undefined && onSetKey && (
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label={S.modelPicker.setKeyOf(item.label)}
                  onClick={() => onSetKey(item.setup!)}
                  className="-my-1 ms-auto"
                >
                  {S.modelPicker.setKey}
                </Button>
              )}
            </div>
          ) : item.kind === "rule" ? (
            <div
              key={item.key}
              style={line(index)}
              className="absolute inset-x-2.5 flex items-center"
            >
              <span className="h-px flex-1 bg-border" />
            </div>
          ) : null,
        )}
        <div
          id={id}
          // ui-allow raw-control: only the lines in sight are here, which the kit's lists cannot do.
          role="listbox"
          aria-label={S.chat.model}
          onClick={(e) => {
            const at = indexAt(e.target);
            if (at >= 0 && !pressed.current) onChoose(at);
            pressed.current = false;
          }}
          onPointerDown={(e) => {
            pressed.current = false;
            const at = indexAt(e.target);
            const item = items[at];
            if (e.pointerType !== "touch" || item?.kind !== "model") return;
            picker.setActive(at);
            clearTimeout(rest.current);
            rest.current = setTimeout(() => {
              pressed.current = true;
              setHint(item.key);
            }, HINT_DELAY);
          }}
          onPointerUp={(e) => {
            if (e.pointerType === "touch") quiet();
          }}
          onPointerCancel={quiet}
          onContextMenu={(e) => {
            if (pressed.current) e.preventDefault();
          }}
        >
          {visible.map(([index, item]) =>
            item.kind === "heading" || item.kind === "rule" ? null : (
              <Line
                key={item.key}
                id={`${id}-${index}`}
                index={index}
                item={item}
                top={line(index).top}
                height={line(index).height}
                active={index === active}
                current={item.kind === "model" ? sameModelRef(item.model, value) : value === null}
                isDefault={item.kind === "model" && sameModelRef(item.model, defaultModel)}
                off={held}
                keys={columns.key}
                shared={item.kind === "model" && shared.has(modelLabel(item.model))}
                words={words}
                sheet={sheet}
                clearLabel={clearLabel}
                place={places[index]!}
                count={places.at(-1)!}
              />
            ),
          )}
        </div>
      </div>
      <span role="status" className="sr-only">
        {searching
          ? items[0]?.kind === "heading"
            ? items[0].label
            : S.models.noSearchResults
          : ""}
      </span>
      {/* Beside the popup, level with its line: over the list it would cover the next ones. */}
      <Tooltip open={hinted !== null}>
        {hinted !== null && (
          <TooltipContent
            side={sheet ? "top" : "right"}
            align={sheet ? "start" : "center"}
            sideOffset={sheet ? 4 : 8}
            collisionPadding={16}
            collisionAvoidance={{ side: "flip", fallbackAxisSide: "none" }}
            anchor={() => besidePopup(document.getElementById(`${id}-${active}`), sheet)}
            className="max-w-64 flex-col items-start gap-1"
          >
            <Explained item={hinted} {...(defaultModel !== undefined ? { defaultModel } : {})} />
          </TooltipContent>
        )}
      </Tooltip>
    </div>
  );
}

/** A box as wide as the popup and as high as the line, for the hint to stand beside. */
function besidePopup(line: HTMLElement | null, sheet: boolean) {
  if (line === null) return null;
  const popup = line.closest('[data-slot$="-content"]');
  if (sheet || popup === null) return line;
  return {
    contextElement: line,
    getBoundingClientRect: () => {
      const { top, height } = line.getBoundingClientRect();
      const { left, width } = popup.getBoundingClientRect();
      return new DOMRect(left, top, width, height);
    },
  };
}

/** What the hint says of a model: what its line had to cut, leave out or draw as an icon. */
function Explained({
  item,
  defaultModel,
}: {
  item: Extract<PickerItem<ModelInfo>, { kind: "model" }>;
  defaultModel?: ModelRefDto;
}) {
  const { model, group } = item;
  const name = modelLabel(model);
  const says = pickerRowTags(model, defaultModel).flatMap((tag) =>
    tag.key === "vision"
      ? [S.modelPicker.readsImages]
      : tag.key === "fastMode"
        ? [S.modelPicker.fastMode]
        : tag.title !== undefined
          ? [tag.title]
          : [],
  );
  if (!hasConfiguredKey(model)) says.push(S.models.noKey);
  return (
    <>
      <span className="font-medium wrap-anywhere">{name}</span>
      <span className="wrap-anywhere">{group.provider.label}</span>
      {model.modelId !== name && <span className="font-mono wrap-anywhere">{model.modelId}</span>}
      {says.map((line) => (
        <span key={line} className="text-pretty">
          {line}
        </span>
      ))}
    </>
  );
}

/** A text with the parts a search matched marked. */
function Found({ text, words }: { text: string; words: readonly string[] }): ReactNode {
  if (words.length === 0) return text;
  const lower = text.toLowerCase();
  const hit = new Array<boolean>(text.length).fill(false);
  // A letter whose lower case is longer than itself (İ) would shift every place after it.
  if (lower.length === text.length) {
    for (const word of words) {
      for (let at = lower.indexOf(word); at >= 0; at = lower.indexOf(word, at + 1)) {
        hit.fill(true, at, at + word.length);
      }
    }
  }
  const parts: ReactNode[] = [];
  for (let from = 0; from < text.length;) {
    let to = from + 1;
    while (to < text.length && hit[to] === hit[from]) to++;
    const part = text.slice(from, to);
    // As the command palette marks what it found.
    parts.push(
      hit[from] ? (
        <mark key={from} className="rounded-xs bg-ring/15 font-medium text-foreground">
          {part}
        </mark>
      ) : (
        part
      ),
    );
    from = to;
  }
  return parts;
}

/** About how wide a text is: a letter takes half an em, a Chinese character a whole one. */
const widthInEm = (text: string) => [...text].reduce((sum, c) => sum + (c > "\u2e7f" ? 1 : 0.5), 0);

/** A provider's name as wide as this is never cut, and a longer one never cut shorter. */
const WHOLE_PROVIDER = 7.5;

/** A tag's Badge: what the Project chose is filled, what the price adds is outlined. */
const tagVariant = (tag: ModelTag) => (tag.tone === "info" ? "secondary" : "outline");

/** One line that can be chosen. */
const Line = memo(function Line({
  id,
  index,
  item,
  top,
  height,
  active,
  current,
  isDefault,
  off,
  keys,
  shared,
  words,
  sheet,
  clearLabel,
  place,
  count,
}: {
  id: string;
  index: number;
  item: PickerItem<ModelInfo>;
  top: string;
  height: string;
  active: boolean;
  /** It is what is chosen now. */
  current: boolean;
  isDefault: boolean;
  /** No model can be chosen now. */
  off: boolean;
  /** Whether some line of this view has the key icon: then every line keeps its place. */
  keys: boolean;
  /** Another line has the same name: the provider tells them apart, so the name gives way first. */
  shared: boolean;
  words: readonly string[];
  sheet: boolean;
  clearLabel: string;
  /** Which of how many. */
  place: number;
  count: number;
}) {
  const model = item.kind === "model" ? item.model : null;
  const disabled = off && item.kind !== "keyless" && item.kind !== "back";
  let label: string;
  let body: ReactNode;
  if (item.kind === "model") {
    const m = item.model;
    const name = modelLabel(m);
    const provider = item.group.provider.label;
    const tags = pickerRowTags(m, isDefault ? m : null);
    const vision = tags.some((t) => t.key === "vision");
    const spelled = tags.filter((t) => t.key !== "vision" && t.key !== "fastMode");
    const keyed = hasConfiguredKey(m);
    // Found by its id alone: the id says why it is here.
    const byId =
      words.length > 0 &&
      m.modelId !== name &&
      words.some((w) => !name.toLowerCase().includes(w) && m.modelId.toLowerCase().includes(w));
    label = [
      name,
      provider,
      ...spelled.map((t) => t.label),
      ...(vision ? [S.modelPicker.readsImages] : []),
      ...(m.fastMode === true ? [S.modelPicker.fastMode] : []),
      ...(keyed ? [] : [S.models.noKey]),
    ].join(", ");
    // Too narrow for two names on one line: under the model's go the provider and the small words.
    const under = sheet && item.mixed;
    const small = under && "@max-sm/list:order-1";
    body = (
      <>
        <ModelMark provider={item.group.id} modelId={m.modelId} name={name} className={MARK_TILE} />
        <span
          className={cn(
            "flex min-w-0 flex-1 items-center gap-x-2",
            under && "@max-sm/list:flex-wrap",
          )}
        >
          <span
            className={cn(
              "min-w-0",
              sheet && !item.mixed ? "line-clamp-2 leading-4.5 wrap-anywhere" : "truncate",
              under && "@max-sm/list:w-full",
              current && "font-medium",
            )}
          >
            <Found text={name} words={words} />
          </span>
          {byId && (
            <span className={cn("min-w-0 truncate font-mono text-xs text-muted-foreground", small)}>
              <Found text={m.modelId} words={words} />
            </span>
          )}
          {spelled.map((tag) => (
            <Badge key={tag.key} variant={tagVariant(tag)} className={cn(small)}>
              {tag.label}
            </Badge>
          ))}
          {m.fastMode === true && (
            <ZapIcon className={cn("size-3.5 shrink-0 text-muted-foreground", small)} />
          )}
          {item.mixed && (
            <span
              className={cn(
                "ms-auto truncate ps-1 text-end text-xs text-muted-foreground",
                shared || widthInEm(provider) <= WHOLE_PROVIDER
                  ? "max-w-3/5 shrink-0"
                  : "min-w-[7.5em] shrink-99",
                // As wide as it is, up to what the small words after it leave.
                under &&
                  "@max-sm/list:ms-0 @max-sm/list:max-w-max @max-sm/list:min-w-0 @max-sm/list:flex-1 @max-sm/list:ps-0 @max-sm/list:text-start",
              )}
            >
              {provider}
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-muted-foreground *:size-3.5">
          {keys && <span>{!keyed && <KeyRoundIcon className="size-full" />}</span>}
          <span>{vision && <ImageIcon className="size-full" />}</span>
          <Tick on={current} />
        </span>
      </>
    );
  } else {
    label =
      item.kind === "clear"
        ? clearLabel
        : item.kind === "keyless"
          ? `${S.modelPicker.modelsWithoutKey}, ${item.count}`
          : S.modelPicker.backToKeyed;
    const Glyph =
      item.kind === "clear" ? XIcon : item.kind === "keyless" ? KeyRoundIcon : ChevronLeftIcon;
    body = (
      <>
        <span className="grid size-4.5 shrink-0 place-items-center">
          <Glyph className="size-4" />
        </span>
        <span className="min-w-0 flex-1 truncate">
          {item.kind === "clear"
            ? clearLabel
            : item.kind === "keyless"
              ? S.modelPicker.modelsWithoutKey
              : S.modelPicker.backToKeyed}
        </span>
        {item.kind === "keyless" && (
          <span className="text-xs text-muted-foreground tabular-nums">{item.count}</span>
        )}
        {item.kind === "keyless" ? (
          <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
        ) : item.kind === "clear" ? (
          <Tick on={current} />
        ) : null}
      </>
    );
  }
  return (
    <div
      id={id}
      // ui-allow raw-control: a line of the listbox above.
      role="option"
      data-index={index}
      data-model={model === null ? undefined : item.key}
      aria-label={label}
      aria-selected={current && (model !== null || item.kind === "clear")}
      aria-disabled={disabled || undefined}
      aria-posinset={place}
      aria-setsize={count}
      style={{ top, height }}
      className={cn(
        "absolute inset-x-0 flex cursor-default items-center gap-2 rounded-md px-2.5 text-sm select-none",
        active && "bg-accent text-accent-foreground",
        disabled && "opacity-50",
      )}
    >
      {body}
    </div>
  );
});

function Tick({ on }: { on: boolean }) {
  return (
    <span aria-hidden className="size-4! shrink-0 text-foreground">
      {on && <CheckIcon className="size-full" />}
    </span>
  );
}
