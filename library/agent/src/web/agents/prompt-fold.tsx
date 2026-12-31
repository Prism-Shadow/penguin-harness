/**
 * What a part of an Agent tells the model, folded at the end of that part's page: the text in a card
 * with its own Save, and under it what each placeholder stands for.
 */
import type { ReactNode } from "react";
import {
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { SettingsBlock, SettingsCard } from "@prismshadow/penguin-library-setting/web/settings-kit";
import { SettingsFold } from "@prismshadow/penguin-library-setting/web/pages/fold";

/** Each placeholder and what it is replaced with. */
export function PlaceholdersCard({
  placeholders,
}: {
  placeholders: ReadonlyArray<readonly string[]>;
}) {
  return (
    <SettingsCard title={S.agent.home.placeholders}>
      <SettingsBlock>
        <DescriptionList size="sm">
          {placeholders.map(([token, meaning]) => (
            <DescriptionListItem key={token}>
              {/* As wide as the longest token: narrower, it would run into its meaning. */}
              <DescriptionListTerm className="min-w-max">{token}</DescriptionListTerm>
              <DescriptionListDetails>{meaning}</DescriptionListDetails>
            </DescriptionListItem>
          ))}
        </DescriptionList>
      </SettingsBlock>
    </SettingsCard>
  );
}

export function PromptFold({
  id,
  title,
  hint,
  footer,
  unsaved,
  placeholders,
  children,
}: {
  /** Unique among all pages' folds. */
  id: string;
  title: string;
  /** When the text reaches the model. */
  hint: string;
  footer?: ReactNode;
  /** The text inside differs from the stored one: said on the fold, which may be closed over it. */
  unsaved: boolean;
  placeholders: ReadonlyArray<readonly string[]>;
  /** `SettingsBlock`s with a `PromptArea` each. */
  children: ReactNode;
}) {
  return (
    <SettingsFold
      id={id}
      title={title}
      holds={unsaved ? S.agent.home.unsavedInside : S.agent.home.promptHolds}
    >
      <SettingsCard footer={footer} footnote={hint}>
        {children}
      </SettingsCard>
      <PlaceholdersCard placeholders={placeholders} />
    </SettingsFold>
  );
}
