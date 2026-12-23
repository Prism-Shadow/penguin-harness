/**
 * The popups that hold the model picker (model-picker-panel.tsx): a popover on the control that
 * opens it, a dialog where nothing does (the in-session `/model` switch, a workbench asking for a
 * model), and for both, in a window narrower than the picker, a sheet of the window's width at its
 * bottom.
 *
 * The popup's size is settled as it opens (use-model-picker.ts): searching or choosing another
 * provider changes what is in it, and nothing around it moves.
 */
import {
  createContext,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import type { ModelInfo } from "@prismshadow/penguin-server/api";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  Popover,
  PopoverContent,
  Sheet,
  SheetContent,
  SheetTitle,
  cn,
} from "@prismshadow/penguin-kit";
import { ModelPickerPanel, type ModelPickerPanelProps } from "./model-picker-panel";
import { useModelPicker, type ModelPicker, type ModelPickerOptions } from "./use-model-picker";

/** Narrower than this the picker's two columns do not fit: it is a sheet. */
const NARROW = "(max-width: 39.99rem)";
const narrowNow = () =>
  typeof window.matchMedia === "function" && window.matchMedia(NARROW).matches;
function onNarrow(changed: () => void) {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const media = window.matchMedia(NARROW);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
}

/** What the popup itself depends on; everything else in the picker happens inside it. */
interface Frame {
  settled: ModelPicker["settled"];
  solo: boolean;
  keyed: boolean;
}

/** The popup's width, and its height as it opened: never more than there is room for. */
const widthOf = ({ solo, keyed }: Frame) =>
  // The names keep their size where a theme packs closer, and the thinking level stands on one line
  // in English too.
  solo || !keyed
    ? "w-[max(calc(var(--spacing)*104),26rem)]"
    : "w-[max(calc(var(--spacing)*144),36rem)]";
const heightOf = (
  { settled, keyed }: Frame,
  layout: "popup" | "sheet",
  around: number,
  room: string,
) =>
  settled === null || !keyed
    ? undefined
    : { height: `min(calc(var(--spacing) * ${settled[layout] + around}), ${room})` };

interface ModelPickerPopupProps extends ModelPickerOptions {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Names the popup for assistive tech ("Choose model", "Switch model"). */
  title: string;
  onPick: (m: ModelInfo) => void;
  /** The control it stands on, a popover trigger; without one the picker is a dialog. */
  trigger?: ReactElement;
  side?: "top" | "bottom";
  align?: "start" | "end";
  /** What the host adds to the foot. */
  foot?: ReactNode;
}

const Picker = createContext<ModelPicker | null>(null);

/**
 * The picker's state stays above the popup and reaches the panel past it, so an arrow key or a
 * letter draws what is in the popup and leaves the popup, its place and its button alone.
 */
export function ModelPickerPopup(props: ModelPickerPopupProps) {
  const narrow = useSyncExternalStore(onNarrow, narrowNow, () => false);
  const picker = useModelPicker(props);
  const { settled, solo, reset } = picker;
  const { keyed } = picker.catalog;
  const popup = useMemo(
    () => <PickerFrame {...props} narrow={narrow} frame={{ settled, solo, keyed }} reset={reset} />,
    [props, narrow, settled, solo, keyed, reset],
  );
  return <Picker value={picker}>{popup}</Picker>;
}

function PanelInPopup(props: Omit<ModelPickerPanelProps, "picker">) {
  const picker = useContext(Picker);
  return picker === null ? null : <ModelPickerPanel {...props} picker={picker} />;
}

function PickerFrame({
  narrow,
  frame,
  reset,
  open,
  onOpenChange,
  title,
  onPick,
  trigger,
  side = "top",
  align = "start",
  foot,
  ...options
}: ModelPickerPopupProps & { narrow: boolean; frame: Frame; reset: () => void }) {
  const layout = narrow ? "sheet" : "popup";
  const closed = (next: boolean) => {
    if (!next) reset();
  };
  const panel = (
    <PanelInPopup
      layout={layout}
      {...options}
      foot={foot}
      onChoose={onPick}
      onClose={() => onOpenChange(false)}
    />
  );
  // The search box, and at the foot what the host adds or, under the providers, the way to the
  // Models page. The half is for the lines between them.
  const around = 11.5 + (foot || (options.stay !== true && !narrow && !frame.solo) ? 11 : 0);
  const sheet = (
    <Sheet open={open && narrow} onOpenChange={onOpenChange} onOpenChangeComplete={closed}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        // The list says what it hides, so the sheet's own hint for that goes.
        className="gap-0 overflow-hidden rounded-t-xl p-0 after:hidden"
        style={heightOf(frame, layout, around + (frame.solo ? 1 : 12), "88dvh")}
        initialFocus={() => firstFocus("sheet-content")}
      >
        <SheetTitle className="sr-only">{title}</SheetTitle>
        {panel}
      </SheetContent>
    </Sheet>
  );
  if (trigger === undefined) {
    return (
      <>
        <Dialog open={open && !narrow} onOpenChange={onOpenChange} onOpenChangeComplete={closed}>
          <DialogContent
            showCloseButton={false}
            // Opened many times a day, it only fades, as the command palette does.
            className={cn(
              "gap-0 overflow-hidden p-0 [--motion-from-scale:1] after:hidden sm:max-w-none",
              widthOf(frame),
            )}
            style={heightOf(frame, layout, around, "100dvh - 2rem")}
            initialFocus={() => firstFocus("dialog-content")}
          >
            <DialogTitle className="sr-only">{title}</DialogTitle>
            {panel}
          </DialogContent>
        </Dialog>
        {sheet}
      </>
    );
  }
  return (
    <>
      <Popover open={open && !narrow} onOpenChange={onOpenChange} onOpenChangeComplete={closed}>
        {trigger}
        <PopoverContent
          aria-label={title}
          side={side}
          align={align}
          className={cn(
            "max-w-[calc(100vw-2rem)] gap-0 overflow-hidden rounded-xl p-0",
            widthOf(frame),
          )}
          style={heightOf(frame, layout, around, "var(--available-height)")}
        >
          {panel}
        </PopoverContent>
      </Popover>
      {sheet}
    </>
  );
}

/**
 * The search box takes the keyboard as the picker opens; under a finger the popup itself does, so
 * no keyboard comes up over the list.
 */
function firstFocus(popup: "sheet-content" | "dialog-content"): HTMLElement | true {
  const touch =
    typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  // The empty state has no search box: its button is the first thing there is.
  return (
    document.querySelector<HTMLElement>(
      touch ? `[data-slot="${popup}"]` : `[data-slot="${popup}"] input`,
    ) ?? true
  );
}

export interface ModelPickerModalProps extends ModelPickerOptions {
  open: boolean;
  onClose: () => void;
  /** Names the dialog for assistive tech ("Choose model", "Switch model"). */
  title: string;
  /** A model was chosen. The host closes the dialog (it owns `open`). */
  onPick: (m: ModelInfo) => void;
}

/** The picker with no trigger of its own. */
export function ModelPickerModal({ onClose, ...props }: ModelPickerModalProps) {
  return (
    <ModelPickerPopup
      {...props}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    />
  );
}
