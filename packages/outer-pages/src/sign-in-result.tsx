/** The page the browser ends on after a sign-in at a model provider (library/model). */
import { StatusIcon } from "@prismshadow/penguin-kit";
import { Notice } from "./notice";

export function SignInResult({ ok }: { ok: boolean }) {
  return (
    <Notice
      media={<StatusIcon status={ok ? "success" : "error"} className="mb-2 size-6" />}
      title="{{title}}"
      text="{{text}}"
    />
  );
}
