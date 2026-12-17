/**
 * The export dialog of an Agent card and the settings Overview: the parts beside the config
 * (Schedules off, since an imported task runs) and the conversations. Instant controls, mounted
 * only while open, so every opening starts at the defaults; the archive goes to the download
 * panel, which shows a refusal with its reason.
 */
import { useId, useState } from "react";
import {
  Button,
  Checkbox,
  DatePicker,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Input,
  Segmented,
  SegmentedItem,
  Spinner,
  cn,
} from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import { S, toastApiError, downloadArchive } from "@prismshadow/penguin-web/internal";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
/** The most Sessions "Latest N" may ask for, as the server caps it. */
const MAX_SESSIONS = 500;

const PARTS = ["skills", "hooks", "memory", "workbenches", "workbenchData", "schedules"] as const;
type Part = (typeof PARTS)[number];
type TraceMode = "none" | "last" | "range";

/** The `traces=` value the controls stand for; null while they hold one the server would refuse. */
function tracesQuery(mode: TraceMode, count: string, from: string, to: string): string | null {
  if (mode === "none") return "none";
  if (mode === "last") {
    const n = Number(count);
    return /^\d+$/.test(count) && n >= 1 && n <= MAX_SESSIONS ? `last:${n}` : null;
  }
  return from !== "" && to !== "" && from <= to ? `${from}..${to}` : null;
}

export interface AgentExportDialogProps extends DialogPresenceProps {
  projectId: string;
  agentId: string;
  /** The Agent's display name, for the title. */
  agentName: string;
  /** The machine the Agent lives on; null for this server. */
  machineId: string | null;
  onClose: () => void;
}

export function AgentExportDialog(props: AgentExportDialogProps) {
  const { projectId, agentId, agentName, machineId, onClose } = props;
  const [parts, setParts] = useState(
    () => Object.fromEntries(PARTS.map((p) => [p, p !== "schedules"])) as Record<Part, boolean>,
  );
  const [mode, setMode] = useState<TraceMode>("none");
  const [count, setCount] = useState("20");
  const [range, setRange] = useState({ from: "", to: "" });
  const [busy, setBusy] = useState(false);
  const traces = tracesQuery(mode, count.trim(), range.from, range.to);
  // A workbench's data means nothing without its source: off with it.
  const on = (part: Part) => parts[part] && (part !== "workbenchData" || parts.workbenches);

  const runExport = async () => {
    if (traces === null) return;
    const query = { ...Object.fromEntries(PARTS.map((p) => [p, on(p) ? "1" : "0"])), traces };
    setBusy(true);
    try {
      await downloadArchive(api.agentArchiveUrl(projectId, agentId, query, machineId), agentId);
      onClose();
    } catch (e) {
      toastApiError(e);
      setBusy(false);
    }
  };

  const box = (part: Part, label: string, hint?: string) => (
    <ExportPart
      label={label}
      {...(hint ? { hint } : {})}
      checked={on(part)}
      disabled={part === "workbenchData" && !parts.workbenches}
      onCheckedChange={(checked) => setParts((p) => ({ ...p, [part]: checked }))}
    />
  );
  const traceModes: Array<[TraceMode, string]> = [
    ["none", S.agent.exportTracesNone],
    ["last", S.agent.exportTracesLast],
    ["range", S.agent.exportTracesRange],
  ];

  return (
    <Dialog
      open={props.open ?? true}
      onOpenChangeComplete={props.onOpenChangeComplete}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.agent.exportTitle(agentName)}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <FieldSet className="gap-3">
            <FieldLegend variant="label">{S.agent.exportInclude}</FieldLegend>
            {box("skills", S.agent.exportSkills)}
            {box("hooks", S.agent.exportHooks)}
            {box("memory", S.agent.tabMemory)}
            {box("workbenches", S.agent.exportWorkbenches)}
            <div className="ps-6">{box("workbenchData", S.agent.exportWorkbenchData)}</div>
            {box("schedules", S.agent.tabSchedules, S.agent.exportSchedulesHint)}
          </FieldSet>
          <FieldSet className="gap-3">
            <FieldLegend variant="label">{S.agent.exportTraces}</FieldLegend>
            <Segmented
              value={mode}
              onValueChange={(next) => setMode(next as TraceMode)}
              aria-label={S.agent.exportTraces}
            >
              {traceModes.map(([value, label]) => (
                <SegmentedItem key={value} value={value}>
                  {label}
                </SegmentedItem>
              ))}
            </Segmented>
            {mode === "last" && (
              <Field data-invalid={traces === null || undefined} className="w-40">
                <Input
                  type="number"
                  min={1}
                  max={MAX_SESSIONS}
                  aria-label={S.agent.exportTracesCount}
                  aria-invalid={traces === null || undefined}
                  value={count}
                  onChange={(e) => setCount(e.target.value)}
                />
                <FieldDescription>{`1–${MAX_SESSIONS}`}</FieldDescription>
              </Field>
            )}
            {mode === "range" && (
              <DatePicker
                mode="range"
                className="w-64"
                aria-label={S.agent.exportTracesRange}
                value={range}
                onValueChange={setRange}
              />
            )}
          </FieldSet>
          <p className="text-sm text-muted-foreground">{S.agent.exportVaultNote}</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {S.common.cancel}
          </Button>
          <Button disabled={traces === null || busy} onClick={() => void runExport()}>
            {busy && <Spinner />}
            {busy ? S.agent.exporting : S.agent.exportAction}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One part to take along: its box, its name beside it, and what it means under that. */
function ExportPart({
  label,
  hint,
  checked,
  disabled,
  onCheckedChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <Field orientation="horizontal" data-disabled={disabled || undefined}>
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onCheckedChange(next)}
      />
      <FieldContent>
        <FieldLabel htmlFor={id} className={cn("font-normal", disabled && "opacity-50")}>
          {label}
        </FieldLabel>
        {hint !== undefined && <FieldDescription>{hint}</FieldDescription>}
      </FieldContent>
    </Field>
  );
}
