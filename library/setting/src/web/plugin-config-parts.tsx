/**
 * The plugin settings pages' own small pieces on the kit: a select whose options this machine may
 * not honour (listed, not pickable), a state as the kit's Status with its meaning on hover, and a
 * plugin's own picture.
 */
import { useState, type CSSProperties, type ReactNode } from "react";
import type { IconRef } from "@prismshadow/penguin-library-plugin/types";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Status,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  type RunStatus,
} from "@prismshadow/penguin-kit";

export interface OptionChoice {
  value: string;
  label: string;
  /** Listed, greyed out, and not pickable. */
  disabled?: boolean;
}

/** A select over choices some of which this machine cannot honour (listed, not pickable). */
export function OptionSelect({
  value,
  options,
  onChange,
  disabled,
  className,
  variant = "default",
  ...control
}: {
  value: string;
  options: readonly OptionChoice[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-errormessage"?: string;
  /** `plain`: a settings row's compact trigger (no edge, ⌃⌄ at the end). */
  variant?: "default" | "plain";
}) {
  return (
    <Select
      items={options}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next === "string" && next !== value) onChange(next);
      }}
    >
      {/* The field size: these selects stand in forms, beside inputs of the same height. A name
          too long for a phone (a mirror's, with its host) takes a second line and is never cut:
          what tells two of them apart is its end. */}
      <SelectTrigger
        variant={variant}
        className={cn(
          "h-auto min-h-8 min-w-0 text-start *:data-[slot=select-value]:text-clip *:data-[slot=select-value]:wrap-anywhere *:data-[slot=select-value]:whitespace-normal",
          variant === "default" && "w-full",
          className,
        )}
        {...control}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A state as the kit's mark and our word; what it means, when the word alone does not say, on hover. */
export function StateMark({
  status,
  label,
  hint,
}: {
  status: RunStatus;
  label: string;
  hint?: string;
}) {
  const mark = (
    <Status status={status} className="text-xs">
      {label}
    </Status>
  );
  if (hint === undefined) return mark;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex min-w-0" />}>{mark}</TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A plugin's own picture: drawn as itself, or — a monochrome one (`tint`) — as a mask in the
 * text colour. One that does not load gives way to `fallback`.
 */
export function PluginImage({
  icon,
  size,
  fallback,
}: {
  icon: IconRef;
  size: number;
  fallback: ReactNode;
}) {
  // Keyed by URL: a new icon (a new revision) is tried afresh.
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === icon.url) return <>{fallback}</>;
  const fail = () => setFailed(icon.url);
  const box: CSSProperties = { width: size, height: size, display: "block", flexShrink: 0 };
  if (!icon.tint) {
    return (
      <img
        src={icon.url}
        alt=""
        aria-hidden
        width={size}
        height={size}
        draggable={false}
        decoding="async"
        onError={fail}
        style={{ ...box, objectFit: "contain" }}
      />
    );
  }
  const mask = `url("${icon.url.replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}")`;
  return (
    <span
      aria-hidden
      style={{
        ...box,
        backgroundColor: "currentColor",
        maskImage: mask,
        WebkitMaskImage: mask,
        maskSize: "contain",
        WebkitMaskSize: "contain",
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskPosition: "center",
      }}
    >
      {/* A mask that fails to load says nothing; this request for the same image is what does. */}
      <img src={icon.url} alt="" hidden onError={fail} />
    </span>
  );
}
