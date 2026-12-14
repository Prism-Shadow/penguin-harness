/**
 * The plugin settings pages' own small pieces on the kit: a select whose options this machine may
 * not honour (listed, not pickable), a state as the kit's Status with its meaning on hover, a
 * section of a page with its title and actions, and a plugin's own picture.
 */
import { useState, type CSSProperties, type ReactNode } from "react";
import type { IconRef } from "@prismshadow/penguin-library-plugin/types";
import {
  InfoPopover,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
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
      {/* The field size: these selects stand in forms, beside inputs of the same height. */}
      <SelectTrigger className={cn("w-full min-w-0", className)} {...control}>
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

/** A part of a page in a dialog: its title (an `h3`) with the "?", actions at the rule's end. */
export function PagePart({
  title,
  info,
  infoSubject,
  actions,
  className,
  children,
}: {
  title: ReactNode;
  info?: ReactNode;
  /** The "?"'s subject when the title is not plain text. */
  infoSubject?: string;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const subject = infoSubject ?? (typeof title === "string" ? title : undefined);
  return (
    <Section className={className}>
      <SectionHeader>
        <SectionTitle render={<h3 />} className="gap-1">
          {title}
          {info !== undefined && info !== null && (
            <InfoPopover {...(subject !== undefined ? { subject } : {})}>{info}</InfoPopover>
          )}
        </SectionTitle>
        {actions !== undefined && actions !== null && (
          <SectionAction className="gap-2">{actions}</SectionAction>
        )}
      </SectionHeader>
      <SectionContent>{children}</SectionContent>
    </Section>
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
