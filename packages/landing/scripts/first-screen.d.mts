export function firstScreenTags(
  manifest: Record<string, { file: string }>,
  page: { css?: string[] },
  base: string,
): string;

export function stylesAfterBoot(html: string): string;
