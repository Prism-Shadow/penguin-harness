/**
 * An app's title and buttons on the window's top row, drawn with the kit from what the app's page
 * says of them (lib/frame-title.ts). Until it has said something, and if it never does, the row has
 * the app's name, where the title will stand. In a dock, on a phone and on a page of its own there
 * is no such row, and the page shows its header.
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from "react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  NativeSelect,
  NativeSelectOption,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderMedia,
  PageHeaderTitle,
  Toggle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
} from "@prismshadow/penguin-kit";
import { ArrowLeftIcon, ChevronDownIcon, PanelRightIcon, PlayIcon } from "lucide-react";
import {
  TITLE_ROW_ATTR,
  TITLE_ROW_MESSAGE,
  TITLE_ROW_PRESS_MESSAGE,
  titleRowOf,
  type TitleRow,
  type TitleRowButton,
} from "./frame-title";
import { useTitleRow } from "./title-row";

const ICONS = { panel: PanelRightIcon, play: PlayIcon };

/** `byHand`: from a menu used by mouse, which leaves the focus on nothing. */
type Press = (from: HTMLElement | null, id: string, value?: string, byHand?: boolean) => void;

/** What the page in `frame` says; `loads` counts the pages it has loaded. */
function useSaid(frame: RefObject<HTMLIFrameElement | null>, loads: number, on: boolean) {
  const [row, setRow] = useState<TitleRow | null>(null);
  /** The page that said it. */
  const saidBy = useRef<Document | null>(null);
  useEffect(() => {
    const hear = ({ source, origin, data }: MessageEvent) => {
      if (source !== frame.current?.contentWindow || origin !== window.location.origin) return;
      const message = data as { type?: unknown; row?: unknown } | null;
      if (message?.type !== TITLE_ROW_MESSAGE) return;
      saidBy.current = frame.current.contentDocument;
      setRow(titleRowOf(message.row));
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, [frame]);
  // Another page in the frame that says nothing: what the last one said is no longer so.
  useEffect(() => {
    if (saidBy.current !== frame.current?.contentDocument) setRow(null);
  }, [frame, loads]);
  useLayoutEffect(() => {
    const root = frame.current?.contentDocument?.documentElement;
    root?.toggleAttribute(TITLE_ROW_ATTR, on && row !== null);
  }, [frame, row, loads, on]);
  return row;
}

/** Passes presses to the page, and brings the focus back once a dialog one of them opened is shut. */
function usePress(frame: RefObject<HTMLIFrameElement | null>, shut: boolean): Press {
  const last = useRef<{ from: HTMLElement | null; opened: boolean } | null>(null);
  useEffect(() => {
    const press = last.current;
    if (press === null) return;
    if (shut) {
      press.opened = true;
      return;
    }
    last.current = null;
    // Not where the page has put the focus on something of its own.
    let at = document.activeElement;
    if (at === frame.current) at = frame.current?.contentDocument?.activeElement ?? null;
    if (press.opened && (at === null || at.localName === "body")) press.from?.focus();
  }, [shut, frame]);
  return useCallback(
    (from, id, value, byHand) => {
      last.current = { from, opened: false };
      // It goes back into the page, where the caret was; what the press opens there takes it.
      if (byHand) frame.current?.focus();
      frame.current?.contentWindow?.postMessage(
        { type: TITLE_ROW_PRESS_MESSAGE, id, ...(value === undefined ? {} : { value }) },
        window.location.origin,
      );
    },
    [frame],
  );
}

interface PartProps {
  button: TitleRowButton;
  off: boolean;
  press: Press;
}

function RowMenu({ button, off, press }: PartProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  /** The page hears of it once the menu is gone: the focus may go to what the page opens. */
  const picked = useRef<{ id: string; byHand: boolean } | null>(null);
  const pick =
    (id: string) =>
    ({ detail }: MouseEvent) => {
      picked.current = { id, byHand: detail > 0 };
    };
  return (
    <DropdownMenu
      onOpenChangeComplete={(open) => {
        if (open || picked.current === null) return;
        const { id, byHand } = picked.current;
        picked.current = null;
        press(trigger.current, id, undefined, byHand);
      }}
    >
      <DropdownMenuTrigger
        ref={trigger}
        disabled={off}
        render={<Button type="button" variant="outline" />}
      >
        {button.label}
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {button.menu!.map((group, index) => (
          <Fragment key={group[0]!.id}>
            {index > 0 && <DropdownMenuSeparator />}
            <DropdownMenuGroup>
              {group.map(({ id, label, disabled, shortcut, menu }) =>
                menu ? (
                  <DropdownMenuSub key={id}>
                    <DropdownMenuSubTrigger disabled={disabled}>{label}</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {menu.map((entry) => (
                        <DropdownMenuItem
                          key={entry.id}
                          disabled={entry.disabled}
                          onClick={pick(entry.id)}
                        >
                          {entry.label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                ) : (
                  <DropdownMenuItem key={id} disabled={disabled} onClick={pick(id)}>
                    {label}
                    {shortcut !== undefined && (
                      <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>
                    )}
                  </DropdownMenuItem>
                ),
              )}
            </DropdownMenuGroup>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RowChoice({ button, off, press }: PartProps) {
  // The choice stands at once; what the page says next holds.
  const [value, setValue] = useState(button.value);
  useEffect(() => setValue(button.value), [button]);
  const id = useId();
  return (
    <span className="flex items-center gap-2">
      <label htmlFor={id} className="text-sm whitespace-nowrap text-muted-foreground">
        {button.label}
      </label>
      <NativeSelect
        id={id}
        value={value}
        disabled={off}
        onChange={({ target }) => {
          setValue(target.value);
          press(target, button.id, target.value);
        }}
      >
        {button.choices!.map((choice, index) => (
          <NativeSelectOption key={index} value={choice.value}>
            {choice.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </span>
  );
}

function RowButton({ button, off, press }: PartProps) {
  const Drawing = button.icon && ICONS[button.icon];
  const content = (
    <>
      {Drawing && <Drawing data-icon="inline-start" />}
      {button.label}
    </>
  );
  const onClick = ({ currentTarget }: MouseEvent<HTMLButtonElement>) =>
    press(currentTarget, button.id);
  const drawn =
    button.pressed === undefined ? (
      <Button
        type="button"
        variant={button.primary ? "default" : "outline"}
        disabled={off}
        onClick={onClick}
      >
        {content}
      </Button>
    ) : (
      // The page says whether it is pressed, so a press here only tells the page.
      <Toggle variant="outline" pressed={button.pressed} disabled={off} onClick={onClick}>
        {content}
      </Toggle>
    );
  if (button.hint === undefined) return drawn;
  return (
    <Tooltip>
      <TooltipTrigger render={drawn} />
      <TooltipContent>{button.hint}</TooltipContent>
    </Tooltip>
  );
}

export function FrameTitleRow({
  frame,
  loads,
  name,
}: {
  frame: RefObject<HTMLIFrameElement | null>;
  /** How many pages the frame has loaded. */
  loads: number;
  /** The app's name, until its page has said its title. */
  name: string;
}) {
  const on = useTitleRow();
  const row = useSaid(frame, loads, on);
  const press = usePress(frame, row?.disabled === true);
  if (!on) return null;
  const back = row?.back;
  return (
    <PageHeader>
      {back && (
        <PageHeaderMedia>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={back.label}
            disabled={row.disabled || back.disabled}
            onClick={({ currentTarget }) => press(currentTarget, back.id)}
          >
            <ArrowLeftIcon aria-hidden />
          </Button>
        </PageHeaderMedia>
      )}
      <PageHeaderContent>
        <PageHeaderTitle>
          {row?.title ?? name}
          {row !== null && row.status !== "" && (
            <Truncate className="min-w-0 text-sm font-normal text-muted-foreground">
              {row.status}
            </Truncate>
          )}
        </PageHeaderTitle>
      </PageHeaderContent>
      {row !== null && row.buttons.length > 0 && (
        <PageHeaderActions>
          {row.buttons.map((button) => {
            const Part = button.menu ? RowMenu : button.choices ? RowChoice : RowButton;
            const off = row.disabled || button.disabled;
            return <Part key={button.id} button={button} off={off} press={press} />;
          })}
        </PageHeaderActions>
      )}
    </PageHeader>
  );
}
