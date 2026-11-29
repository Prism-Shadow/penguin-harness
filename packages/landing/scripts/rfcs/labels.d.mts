export const RFC_LABEL: string;
export const RFC_LABEL_COLOR: string;
export const RFC_NUMBER_LABEL_COLOR: string;
export function isRfcNumberLabel(name: string): boolean;
export function rfcNumbersInPaths(paths: readonly string[]): string[];
export function rfcLabelsFor(input: {
  title?: string;
  paths?: readonly string[];
  knownNumbers?: readonly string[];
}): string[];
