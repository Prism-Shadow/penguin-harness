/** What these pages share: a title, a line under it, at most one thing to press. */
import type { ComponentProps, ReactNode } from "react";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Heading,
} from "@prismshadow/penguin-kit";

/** The page's one heading, in the size of a notice's title. */
export function NoticeTitle(props: ComponentProps<typeof Heading>) {
  return <Heading level={5} render={<h1 />} aria-level={1} {...props} />;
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
