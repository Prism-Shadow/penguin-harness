/**
 * The shield over a page an agent is driving, while the user's input to it is blocked: it lies
 * over the whole box the page is drawn in (the owner places that box) and takes every press,
 * scroll and context menu before the page gets it. Over it the pointer is a "not allowed" cursor.
 *
 * It says nothing itself: what is going on, and "Take control", are on the bar the owner keeps
 * above the page the whole time the agent drives (the built-in browser's driving bar). A press on
 * the page is told to `onPress`, so the owner can point at that bar's button.
 */
import type { PointerEvent } from "react";

export interface DrivingShieldProps {
  /** A press on the page, which went no further. */
  onPress?: () => void;
}

export function DrivingShield({ onPress }: DrivingShieldProps) {
  const pressed = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    onPress?.();
  };
  return (
    <div
      data-testid="driving-shield"
      className="driving-shield absolute inset-0"
      onPointerDown={pressed}
      onContextMenu={(event) => event.preventDefault()}
    />
  );
}
