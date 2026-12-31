/** "Retry" beside what could not be read: it keeps its place and the keyboard's focus while it asks. */
import { useEffect, useRef, useState } from "react";
import { Button, Spinner } from "@prismshadow/penguin-kit";
import { S } from "../../lib/strings";

/** How long a press is seen to ask, at least: the same refusal is back within a frame or two. */
const ASKING_MS = 400;

export function ListRetry({
  onRetry,
  size = "default",
}: {
  onRetry: () => Promise<void>;
  size?: "default" | "sm" | "xs";
}) {
  const [asking, setAsking] = useState(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const ask = async () => {
    setAsking(true);
    await Promise.all([onRetry(), new Promise((done) => setTimeout(done, ASKING_MS))]);
    if (here.current) setAsking(false);
  };
  return (
    <Button
      size={size}
      variant="outline"
      disabled={asking}
      focusableWhenDisabled
      onClick={() => void ask()}
    >
      {/* The spinner stands over the word, so the button keeps its width. */}
      <span className={asking ? "opacity-0" : undefined}>{S.common.retry}</span>
      {asking && <Spinner className="absolute" />}
    </Button>
  );
}
