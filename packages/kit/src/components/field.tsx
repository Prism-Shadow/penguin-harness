"use client"

import { useMemo, useRef } from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { usePresence } from "../lib/presence"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

import { InfoPopover } from "./info-popover"
import { useKitStrings } from "./kit-provider"
import { Label } from "./label"
import { Separator } from "./separator"

function FieldSet({ className, ...props }: React.ComponentProps<"fieldset">) {
  return (
    <fieldset
      data-slot="field-set"
      className={cn("pk-field-set flex flex-col", className)}
      {...props}
    />
  )
}

function FieldOptional() {
  const t = useKitStrings()
  return (
    <span data-slot="field-optional" className="pk-field-optional">
      {t.optional}
    </span>
  )
}

function FieldLegend({
  className,
  variant = "legend",
  optional = false,
  children,
  ...props
}: React.ComponentProps<"legend"> & {
  variant?: "legend" | "label"
  /** Marks the field optional: "(optional)" after the legend, in the muted ink. */
  optional?: boolean
}) {
  return (
    <legend
      data-slot="field-legend"
      data-variant={variant}
      className={cn("pk-field-legend", optional && "flex items-center gap-2", className)}
      {...props}
    >
      {children}
      {optional && <FieldOptional />}
    </legend>
  )
}

function FieldGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-group"
      className={cn(
        "pk-field-group group/field-group @container/field-group flex w-full flex-col",
        className
      )}
      {...props}
    />
  )
}

const fieldVariants = cva("pk-field group/field flex w-full", {
  variants: {
    orientation: {
      vertical:
        "pk-field-orientation-vertical flex-col *:w-full [&>.sr-only]:w-auto",
      horizontal:
        "pk-field-orientation-horizontal flex-row *:data-[slot=field-label]:flex-auto",
      responsive:
        "pk-field-orientation-responsive flex-col *:w-full @md/field-group:flex-row @md/field-group:*:w-auto @md/field-group:*:data-[slot=field-label]:flex-auto [&>.sr-only]:w-auto",
    },
  },
  defaultVariants: {
    orientation: "vertical",
  },
})

function Field({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof fieldVariants>) {
  return (
    <div
      role="group"
      data-slot="field"
      data-orientation={orientation}
      className={cn(fieldVariants({ orientation }), className)}
      {...props}
    />
  )
}

function FieldContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-content"
      className={cn(
        "pk-field-content group/field-content flex flex-1 flex-col leading-snug",
        className
      )}
      {...props}
    />
  )
}

/**
 * The field's label. With `info`, a circled "?" follows it ({@link InfoPopover}): it sits beside
 * the `<label>`, not inside it, since a label would pass its clicks to the "?" (a label's activation
 * goes to its first control), so associate the label with `htmlFor`.
 *
 * With `optional`, a muted "(optional)" follows the text, inside the label so it is part of the
 * field's name. The Forms pattern marks the optional fields and never the required ones: a
 * required control keeps its native `required` for assistive technology, and nothing is drawn.
 */
function FieldLabel({
  className,
  info,
  infoSubject,
  optional = false,
  children,
  ...props
}: React.ComponentProps<typeof Label> & {
  /** An explanation behind a "?" after the label. */
  info?: React.ReactNode
  /** What the "?" is named after ("More info: Vault"); defaults to the label's text. */
  infoSubject?: string
  /** Marks the field optional: "(optional)" after the label, in the muted ink. */
  optional?: boolean
}) {
  const label = (
    <Label
      data-slot="field-label"
      className={cn(
        "pk-field-label group/field-label peer/field-label flex w-fit",
        "has-[>[data-slot=field]]:w-full has-[>[data-slot=field]]:flex-col",
        className
      )}
      {...props}
    >
      {children}
      {optional && <FieldOptional />}
    </Label>
  )
  if (info === undefined || info === null || info === false) return label
  return (
    <div
      data-slot="field-label-row"
      className="pk-field-label-row group-data-[orientation=horizontal]/field:flex-auto"
    >
      {label}
      <InfoPopover subject={infoSubject ?? (typeof children === "string" ? children : undefined)}>
        {info}
      </InfoPopover>
    </div>
  )
}

function FieldTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-label"
      className={cn("pk-field-title flex w-fit items-center", className)}
      {...props}
    />
  )
}

function FieldDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="field-description"
      className={cn(
        "pk-field-description leading-normal font-normal group-has-data-horizontal/field:text-balance",
        "last:mt-0 nth-last-2:-mt-1",
        "[&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
        className
      )}
      {...props}
    />
  )
}

function FieldSeparator({
  children,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  children?: React.ReactNode
}) {
  return (
    <div
      data-slot="field-separator"
      data-content={!!children}
      className={cn("pk-field-separator relative", className)}
      {...props}
    >
      <Separator className="absolute inset-0 top-1/2" />
      {children && (
        <span
          className="pk-field-separator-content relative mx-auto block w-fit bg-background"
          data-slot="field-separator-content"
        >
          {children}
        </span>
      )}
    </div>
  )
}

function FieldError({
  className,
  children,
  errors,
  ref,
  ...props
}: React.ComponentProps<"div"> & {
  errors?: Array<{ message?: string } | undefined>
}) {
  const content = useMemo(() => {
    if (children) {
      return children
    }

    if (!errors?.length) {
      return null
    }

    const uniqueErrors = [
      ...new Map(errors.map((error) => [error?.message, error])).values(),
    ]

    if (uniqueErrors?.length == 1) {
      return uniqueErrors[0]?.message
    }

    return (
      <ul className="ml-4 flex list-disc flex-col gap-1">
        {uniqueErrors.map(
          (error, index) =>
            error?.message && <li key={index}>{error.message}</li>
        )}
      </ul>
    )
  }, [children, errors])

  // The message opens on its height and fades in, and closes the same way once fixed, still
  // showing its last words while it leaves.
  const presenceRef = useRef<HTMLDivElement>(null)
  const mounted = usePresence(presenceRef, !!content, { height: true })
  const composedRef = useComposedRefs(ref, presenceRef)
  const last = useRef(content)
  if (content) last.current = content

  if (!mounted) {
    return null
  }

  return (
    <div
      ref={composedRef}
      role="alert"
      data-slot="field-error"
      className={cn("pk-field-error font-normal", className)}
      {...props}
    >
      {content || last.current}
    </div>
  )
}

export {
  Field,
  FieldLabel,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldContent,
  FieldTitle,
  fieldVariants,
}
