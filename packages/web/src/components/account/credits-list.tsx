/**
 * Credit lists: the fonts the app bundles and the icon families its icons are drawn from, which
 * themes use each, and the licence each ships under, with the licence's full text one click away.
 * The lists come from the UI package's credits (the same records its licence files are checked
 * against), so a face or an icon family added or dropped there appears or disappears here without
 * an edit.
 *
 * MiSans's licence asks software that uses the face to credit it, and this is where the app
 * does: the face is listed with its licence for every account and every backend, inside the App
 * info dialog's credits section, which the account menu offers to everyone, the desktop shell's
 * window included. The lists and nothing else; the section around them already names them.
 *
 * Each credit is an `Item` (its name, then a `DescriptionList` of its themes, licence and source),
 * and its licence text sits behind a kit `Fold`, in a `CodeBlock` that scrolls inside a capped
 * height rather than pushing the next font a screen away.
 */
import { FONT_CREDITS, ICON_CREDITS } from "@prismshadow/penguin-kit/credits";
import type { ThemeId } from "@prismshadow/penguin-kit/themes";
import {
  CodeBlock,
  CodeBlockContent,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Fold,
  FoldContent,
  FoldTrigger,
  Item,
  ItemContent,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
  Link,
} from "@prismshadow/penguin-kit";
import { Fragment } from "react";

import { S } from "../../lib/strings";

/** A theme id in the reader's words. */
function themeName(id: ThemeId): string {
  return S.settings.themeNames[id];
}

function LicenseText({ text }: { text: string }) {
  return (
    <Fold>
      <FoldTrigger size="xs">{S.appInfo.creditsLicenseText}</FoldTrigger>
      <FoldContent className="mt-2">
        <CodeBlock size="sm">
          <CodeBlockContent wrap className="max-h-64">
            {text}
          </CodeBlockContent>
        </CodeBlock>
      </FoldContent>
    </Fold>
  );
}

/** One credited font or icon family, in the shape both credit lists share. */
interface Credit {
  readonly name: string;
  readonly themes: readonly ThemeId[];
  readonly source: string;
  readonly licenseTitle: string;
  readonly licenseText: string;
}

function CreditRow({ font }: { font: Credit }) {
  return (
    <Item size="sm" className="items-start px-0">
      <ItemContent className="gap-2">
        <ItemTitle>{font.name}</ItemTitle>
        <DescriptionList size="sm">
          <DescriptionListItem>
            <DescriptionListTerm>{S.appInfo.creditsThemes}</DescriptionListTerm>
            {/* A face no theme sets by default (IBM Plex Sans Condensed) still ships, so it is
                listed and licensed like the rest, and says so rather than leaving the line blank. */}
            <DescriptionListDetails>
              {font.themes.length > 0
                ? font.themes.map(themeName).join(" · ")
                : S.appInfo.creditsNoTheme}
            </DescriptionListDetails>
          </DescriptionListItem>
          <DescriptionListItem>
            <DescriptionListTerm>{S.appInfo.creditsLicense}</DescriptionListTerm>
            <DescriptionListDetails>{font.licenseTitle}</DescriptionListDetails>
          </DescriptionListItem>
          <DescriptionListItem>
            <DescriptionListTerm>{S.appInfo.creditsSource}</DescriptionListTerm>
            <DescriptionListDetails className="break-all">
              <Link href={font.source} external>
                {font.source}
              </Link>
            </DescriptionListDetails>
          </DescriptionListItem>
        </DescriptionList>
        <LicenseText text={font.licenseText} />
      </ItemContent>
    </Item>
  );
}

function CreditList({ label, credits }: { label: string; credits: readonly Credit[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">{label}</h3>
      <ItemGroup>
        {credits.map((credit, i) => (
          <Fragment key={credit.name}>
            {i > 0 && <ItemSeparator />}
            <CreditRow font={credit} />
          </Fragment>
        ))}
      </ItemGroup>
    </section>
  );
}

export function CreditsList() {
  return (
    <div className="flex flex-col gap-6">
      <CreditList
        label={S.appInfo.creditsFonts}
        credits={FONT_CREDITS.map((font) => ({ ...font, name: font.family }))}
      />
      <CreditList label={S.appInfo.creditsIcons} credits={ICON_CREDITS} />
    </div>
  );
}
