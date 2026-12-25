/**
 * Standalone `<Label>` primitive (`@prismshadow/penguin-ui/primitives`).
 *
 * Always renders a native `<label>` element so both explicit association (`<Label htmlFor="id">`)
 * and implicit control wrapping (`<Label>Enable <input type="checkbox" /></Label>`) work as
 * standard HTML labels. `Field` keeps its internal `FieldLabel` `<span>` helper when `Field`
 * itself already wraps the row in `<label>`.
 */
import type { LabelHTMLAttributes, ReactNode, Ref } from "react";
import { RequiredMark } from "../components/forms/field/field";
import { cn } from "./cn";

export interface LabelProps extends LabelHTMLAttributes<HTMLLabelElement> {
  ref?: Ref<HTMLLabelElement>;
  /** Renders the decorative red `*` mark beside a required control. */
  required?: boolean;
  /** Own the line with bottom margin (`true` by default); `false` when sharing a flex row with `InfoPopover`. */
  block?: boolean;
  children?: ReactNode;
}

export function Label({
  ref,
  required,
  block = true,
  htmlFor,
  className,
  children,
  ...rest
}: LabelProps) {
  const baseClass = `text-xs font-semibold text-fg-muted${block ? " mb-1 block" : ""}`;
  return (
    <label
      ref={ref}
      {...(htmlFor !== undefined ? { htmlFor } : {})}
      className={className ? cn(baseClass, className) : baseClass}
      {...rest}
    >
      {children}
      {required && <RequiredMark />}
    </label>
  );
}
