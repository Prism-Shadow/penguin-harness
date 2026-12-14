/**
 * `Button` for `@prismshadow/penguin-ui/primitives`: the root entry's `Button`, plus the shadcn/ui
 * variant names (`default`, `outline`, `destructive`) and an ambient default size that compound
 * slots such as `DialogFooter` supply. The root entry's `Button` is unchanged.
 */
import { createContext, useContext } from "react";
import {
  Button as BaseButton,
  buttonClass as baseButtonClass,
} from "../components/actions/button/button";
import type {
  ButtonProps as BaseButtonProps,
  ButtonSize,
  ButtonVariant,
} from "../components/actions/button/button";

/** The five canonical variants, plus the shadcn/ui names for three of them. */
export type ButtonVariantInput = ButtonVariant | "default" | "outline" | "destructive";

export interface ButtonProps extends Omit<BaseButtonProps, "variant"> {
  variant?: ButtonVariantInput;
}

/** The default size of an unsized `Button` below a compound slot (`DialogFooter` gives `"sm"`). */
export const ButtonSizeContext = createContext<ButtonSize | undefined>(undefined);

export function resolveButtonVariant(variant: ButtonVariantInput): ButtonVariant {
  if (variant === "default") return "primary";
  if (variant === "outline") return "secondary";
  if (variant === "destructive") return "danger";
  return variant;
}

export function Button({ variant, size, ...rest }: ButtonProps) {
  const inherited = useContext(ButtonSizeContext);
  const resolvedSize = size ?? inherited;
  return (
    <BaseButton
      {...rest}
      {...(variant !== undefined ? { variant: resolveButtonVariant(variant) } : {})}
      {...(resolvedSize !== undefined ? { size: resolvedSize } : {})}
    />
  );
}

export function buttonClass(
  variant: ButtonVariantInput,
  size: Exclude<ButtonSize, "icon" | "icon-sm">,
): string {
  return baseButtonClass(resolveButtonVariant(variant), size);
}
