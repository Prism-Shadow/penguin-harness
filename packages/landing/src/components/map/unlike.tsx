/** The Skills one is easily taken for, and what tells them apart. */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { GuideSkill } from "../../../../docs/map/src/types";

export function Unlike({ of }: { of: NonNullable<GuideSkill["unlike"]> }) {
  const { locale } = useSiteLocale();
  return (
    <ul className="map-unlike">
      {of.map(({ name, how }) => (
        <li key={name}>
          <code>{name}</code> {how[locale]}
        </li>
      ))}
    </ul>
  );
}
