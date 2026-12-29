/** What a saved model is used as, in its dialog: a job to a row, with who holds it or the way to it. */
import { useId, type ReactNode } from "react";
import { Item, ItemActions, ItemContent, ItemGroup, ItemTitle } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

export function ModelUses({ children }: { children: ReactNode }) {
  const title = useId();
  return (
    <section aria-labelledby={title} className="flex flex-col gap-2">
      <h3 id={title} className="text-sm text-muted-foreground">
        {S.models.useAs}
      </h3>
      <ItemGroup variant="outline">{children}</ItemGroup>
    </section>
  );
}

export function ModelUse({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Item size="sm">
      <ItemContent>
        <ItemTitle>{title}</ItemTitle>
      </ItemContent>
      <ItemActions beside>{children}</ItemActions>
    </Item>
  );
}
