/** What these pages share: a title, a line under it, at most one thing to press. */
import type { ComponentProps, ReactNode } from "react";
import {
  cn,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@prismshadow/penguin-kit";

export function NoticeTitle(props: ComponentProps<"h1">) {
  return <h1 {...props} className={cn("font-heading text-base font-semibold", props.className)} />;
}

export function NoticeText(props: ComponentProps<"p">) {
  return <p {...props} className={cn("min-h-lh text-sm text-muted-foreground", props.className)} />;
}

/** The whole page is one message. */
export function Notice(props: {
  id?: string;
  media?: ReactNode;
  title: ReactNode;
  text: ReactNode;
  action?: ReactNode;
}) {
  return (
    <main id={props.id} className="flex h-full">
      <Empty>
        <EmptyHeader>
          {props.media}
          <EmptyTitle role="heading" aria-level={1}>
            {props.title}
          </EmptyTitle>
          <EmptyDescription>{props.text}</EmptyDescription>
        </EmptyHeader>
        {props.action && <EmptyContent>{props.action}</EmptyContent>}
      </Empty>
    </main>
  );
}
