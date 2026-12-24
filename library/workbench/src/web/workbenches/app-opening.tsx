/**
 * An app that is opening: nothing in the first second, since most open sooner; then a mark that it goes
 * on; after three, what the wait is, since only an app that is opened for the first time takes longer.
 */
import { useEffect, useState, type ReactNode } from "react";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  Spinner,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

const MARK_MS = 1000;
const WORDS_MS = 3000;

export function AppOpening({
  children,
}: {
  /** A line under the state, there with the mark. */ children?: ReactNode;
}) {
  const [wait, setWait] = useState<"short" | "mark" | "words">("short");
  useEffect(() => {
    const mark = setTimeout(() => setWait("mark"), MARK_MS);
    const words = setTimeout(() => setWait("words"), WORDS_MS);
    return () => {
      clearTimeout(mark);
      clearTimeout(words);
    };
  }, []);
  return (
    <Empty className="h-full" aria-busy>
      <EmptyHeader>
        <EmptyMedia variant="icon" className={wait === "short" ? "invisible" : undefined}>
          <Spinner />
        </EmptyMedia>
        {/* The words' room is there from the start, so the mark stays where it is as they come. */}
        <EmptyDescription role="status" className={wait === "words" ? undefined : "invisible"}>
          {S.workbenches.preparingPage}
        </EmptyDescription>
      </EmptyHeader>
      {children && (
        <EmptyContent className={wait === "short" ? "invisible" : undefined}>
          {children}
        </EmptyContent>
      )}
    </Empty>
  );
}
