/**
 * `@prismshadow/penguin-ui/primitives` — standardized, `shadcn/ui`-shaped UI primitives and
 * compound components built on PenguinHarness's `--ui-*` token contract and theme hooks.
 *
 * Every component here delegates to the same underlying renderers, portal positioning, Esc-layer
 * stack and focus traps as `@prismshadow/penguin-ui`, while keeping its declaration surface lean
 * (~30 primitives + form hooks, free of domain views) for both Web App modules and Agent
 * Workbenches.
 */

// Class utility & layout scales
export { cn } from "./cn";
export type { ClassValue } from "./cn";
export { ICON_GAP, ICON_SIZE } from "../icon-scale";

// Compound Dialog & AlertDialog
export * from "./dialog";
export * from "./alert-dialog";

// Compound DropdownMenu
export * from "./dropdown-menu";

// Compound Alert (Notice)
export * from "./alert";

// Actions
export * from "../components/actions/button/button";
export * from "../components/actions/button/inline-icon-button";
export * from "../components/actions/close-button/close-button";
export * from "../components/actions/copy-button/copy-button";
export * from "../components/actions/kbd/kbd";

// Cards, Sections, Separators & Disclosures
export * from "../components/layout/card/card";
export * from "./separator";
export * from "../components/layout/fold/fold";
export * from "../components/layout/collapsible-section/collapsible-section";
export * from "../components/layout/ruled-section/ruled-section";
export * from "../components/overlays/info-popover/info-popover";
export * from "../components/overlays/info-popover/help-fold";
export * from "../components/overlays/tooltip/tooltip";
export * from "../components/overlays/drawer/drawer";
export * from "../components/overlays/drawer/sheet";

// Navigation & Tabs
export * from "../components/navigation/tabs/tabs";

// Forms & Labels
export * from "../components/forms/field/field";
export { Label } from "./label";
export type { LabelProps } from "./label";
export * from "../components/forms/input/input";
export * from "../components/forms/password-input/password-input";
export * from "../components/forms/search-input/search-input";
export * from "../components/forms/select/select";
export * from "../components/forms/select/option-menu";
export * from "../components/forms/select/form-picker";
export * from "../components/forms/checkbox/checkbox";
export * from "../components/forms/radio/radio";
export * from "../components/forms/switch/switch";
export * from "../components/forms/toggle-row/toggle-row";
export * from "../components/forms/pref-row/pref-row";
export * from "../components/forms/segmented/segmented";
export * from "../components/forms/choice-group/choice-group";
export * from "../components/forms/number-input/number-input";
export * from "../components/forms/slider/slider";
export { DateField } from "../components/forms/date-time/date-field";
export type { DateFieldProps } from "../components/forms/date-time/date-field";
export { TimeField } from "../components/forms/date-time/time-field";
export type { TimeFieldProps } from "../components/forms/date-time/time-field";
export { DateTimeField } from "../components/forms/date-time/date-time-field";
export type { DateTimeFieldProps } from "../components/forms/date-time/date-time-field";
export { DateRangeField } from "../components/forms/date-time/date-range-field";
export type {
  DateRangeFieldProps,
  DateRangeValue,
} from "../components/forms/date-time/date-range-field";
export * from "../components/forms/unsaved-changes/unsaved-changes";
export * from "../components/forms/unsaved-changes/use-unsaved-changes";

// Feedback & Data Display
export * from "../components/feedback/badge/badge";
export * from "../components/feedback/pill/pill";
export * from "../components/feedback/skeleton/skeleton";
export * from "../components/icons/spinner/spinner";
export * from "../components/feedback/waiting/waiting";
export * from "../components/feedback/empty-state/empty-state";
export * from "../components/feedback/load-failed/load-failed";
export * from "../components/feedback/progress-bar/progress-bar";
export * from "../components/overlays/toaster/toaster";
export {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableCell,
  TableHeaderCell,
  TableHeaderCell as TableHead,
  TableHeaderCell as TableHeadCell,
} from "../components/data/table/table";
export type {
  TableProps,
  TableHeaderProps,
  TableSize,
  TableAlign,
  TableHeaderCellProps,
  TableHeaderCellProps as TableHeadProps,
  TableCellProps,
} from "../components/data/table/table";
export * from "../components/data/key-value/key-value";
