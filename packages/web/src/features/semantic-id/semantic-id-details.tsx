/**
 * The id in a create dialog that makes it from the name: folded away under "Details", where the
 * person sees it follow the name, and can type another.
 */
import { useState, type ComponentProps, type ReactNode } from "react";
import { Fold, FoldContent, FoldTrigger } from "@prismshadow/penguin-kit";
import { S } from "../../lib/strings";
import { SemanticIdField } from "./semantic-id-field";

/**
 * The fold at the end of a create dialog. It opens by itself when something in it is `needed` (a
 * refused id, one restored from a draft); from then on it stays as the person leaves it.
 */
export function DetailsFold({ needed, children }: { needed: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(needed);
  const [was, setWas] = useState(needed);
  if (was !== needed) {
    setWas(needed);
    if (needed) setOpen(true);
  }
  return (
    <Fold open={open} onOpenChange={setOpen}>
      <FoldTrigger className="-ms-2 text-muted-foreground">{S.semanticId.details}</FoldTrigger>
      <FoldContent className="pt-2">{children}</FoldContent>
    </Fold>
  );
}

type MadeIdFieldProps = Omit<ComponentProps<typeof SemanticIdField>, "onBlur"> & {
  /** The id made from the name, shown while nothing is typed (`value` is what was typed). */
  made: string;
};

/** The id field that follows the name until another id is typed, for a fold that holds more than it. */
export function MadeIdField({ value, made, onChange, ...field }: MadeIdFieldProps) {
  /** The box is being typed in: emptied, it stays empty until it is left. */
  const [typing, setTyping] = useState(false);
  return (
    <SemanticIdField
      {...field}
      value={typing || value !== "" ? value : made}
      onChange={(next) => {
        setTyping(true);
        onChange(next);
      }}
      onBlur={() => setTyping(false)}
    />
  );
}

export function SemanticIdDetails({
  restored = false,
  ...field
}: MadeIdFieldProps & {
  /** The typed id came back with a draft: the fold starts open, so it can't go out unseen. */
  restored?: boolean;
}) {
  return (
    <DetailsFold needed={field.error !== undefined || restored}>
      <MadeIdField {...field} />
    </DetailsFold>
  );
}
