/**
 * Compound Alert family (`Alert`, `AlertTitle`, `AlertDescription`).
 *
 * Delegates directly to `Notice` (and `NoticeStrip` underneath), so every theme pack's
 * `.ui-notice` selector, `[data-slot="lead|icon|title|body|actions"]` anatomy, dismiss cross,
 * retry button and affirmative action render identically to `Notice`.
 */
import { Fragment, isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { Notice } from "../components/feedback/notice/notice";
import type {
  NoticeAction,
  NoticeDismiss,
  NoticeVariant,
} from "../components/feedback/notice/notice";
import { NoticeStrip } from "../components/feedback/notice/notice-strip";
import type { NoticeStripTone } from "../components/feedback/notice/notice-strip";
import { flattenChildren } from "./children";

export { NoticeStrip as AlertStrip };
export type {
  NoticeStripTone as AlertStripTone,
  NoticeAction as AlertAction,
  NoticeDismiss as AlertDismiss,
};

export type AlertTone = NoticeStripTone | "destructive";
export type AlertVariant = NoticeVariant | "default" | "destructive";

export interface AlertTitleProps {
  children?: ReactNode;
}

export function AlertTitle({ children }: AlertTitleProps) {
  return <>{children}</>;
}

export interface AlertDescriptionProps {
  children?: ReactNode;
}

export function AlertDescription({ children }: AlertDescriptionProps) {
  return <>{children}</>;
}

export interface AlertProps {
  tone?: AlertTone;
  /** Box shape (`"inline"` default, `"callout"`, `"strip"`, `"banner"`), plus `"destructive"` shorthand. */
  variant?: AlertVariant;
  /** Optional heading prop (may also be supplied as `<AlertTitle>`). */
  title?: ReactNode;
  /** Leading 24x24 `ICONS` path or rendered node. */
  glyph?: string | ReactNode;
  dismiss?: NoticeDismiss;
  retry?: NoticeAction;
  action?: NoticeAction;
  role?: "alert" | "status";
  className?: string;
  children?: ReactNode;
}

export function Alert({
  tone,
  variant = "inline",
  title: titleProp,
  glyph,
  dismiss,
  retry,
  action,
  role,
  className,
  children,
}: AlertProps) {
  const resolvedTone: NoticeStripTone =
    tone === "destructive"
      ? "danger"
      : tone !== undefined
        ? tone
        : variant === "destructive"
          ? "danger"
          : "neutral";
  const resolvedVariant: NoticeVariant =
    variant === "default" || variant === "destructive" ? "inline" : variant;

  let slotTitle: ReactNode = titleProp;
  const bodyParts: { key: string; node: ReactNode }[] = [];
  const items = flattenChildren(children);
  for (let i = 0; i < items.length; i++) {
    const child = items[i]!;
    const key = isValidElement(child) && child.key !== null ? `${i}:${String(child.key)}` : `.${i}`;
    if (isValidElement(child) && child.type === AlertTitle && slotTitle === undefined) {
      slotTitle = (child as ReactElement<AlertTitleProps>).props.children;
    } else if (isValidElement(child) && child.type === AlertDescription) {
      bodyParts.push({ key, node: (child as ReactElement<AlertDescriptionProps>).props.children });
    } else {
      bodyParts.push({ key, node: child });
    }
  }

  return (
    <Notice
      tone={resolvedTone}
      variant={resolvedVariant}
      {...(slotTitle !== undefined ? { title: slotTitle } : {})}
      {...(glyph !== undefined ? { glyph } : {})}
      {...(dismiss !== undefined ? { dismiss } : {})}
      {...(retry !== undefined ? { retry } : {})}
      {...(action !== undefined ? { action } : {})}
      {...(role !== undefined ? { role } : {})}
      {...(className !== undefined ? { className } : {})}
    >
      {bodyParts.length === 0
        ? undefined
        : bodyParts.length === 1
          ? bodyParts[0]!.node
          : bodyParts.map((part) => <Fragment key={part.key}>{part.node}</Fragment>)}
    </Notice>
  );
}
