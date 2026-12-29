/** The product's logo, a white square that takes its size and its corners from `className`. Decorative. */
import { PENGUIN_LOGO_URL } from "./brand-logo";

export function PenguinLogo({ className }: { className: string }) {
  return (
    <img
      src={PENGUIN_LOGO_URL}
      alt=""
      aria-hidden
      draggable={false}
      className={`select-none ${className}`}
    />
  );
}
