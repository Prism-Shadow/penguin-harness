/**
 * A plugin's page (lib/plugin-pages.ts says which exist): the personal part, what its web half
 * contributes for every viewer, and, for an admin, the server part: its settings groups
 * (plugins-section.tsx) and its admin-only contributed pages. With both, each is headed by whom it
 * applies to.
 *
 * The groups are drawn whenever this server declares one or the Project has a connected machine: the
 * machine picker is how an admin reaches a group another machine declares.
 */
import type { ReactNode } from "react";
import { InsetGroup, InsetGroupDescription, InsetGroupLabel } from "@prismshadow/penguin-kit";
import type { SettingsSectionCode } from "@prismshadow/penguin-web-plugin";
import { PluginIcon, S, useSessionsIfAny } from "@prismshadow/penguin-web/internal";
import { pluginOf, type PluginPage, type PluginSectionRef } from "./lib/plugin-pages";
import { PluginsSection } from "./plugins-section";
import { useSectionProps } from "./section-props";

type Page = PluginPage<SettingsSectionCode>;

export function PluginPageIcon({ page, size }: { page: Page; size: number | "fill" }) {
  return <PluginIcon plugin={pluginOf(page)} size={size} />;
}

/** The plugin's version as the page shows it ('v0.2.21'), or nothing when it has none. */
export function pluginVersionLabel(page: Page): string | undefined {
  const version = page.library?.version ?? page.version;
  return version !== undefined && version !== "" ? `v${version}` : undefined;
}

/** A part's or a page's heading, and what it is under it. */
function PartHeading({
  title,
  info,
  level,
}: {
  title: string;
  info: ReactNode | undefined;
  level: "part" | "page";
}) {
  return (
    <InsetGroup className="gap-1">
      {level === "part" ? (
        <InsetGroupLabel className="text-sm font-medium text-muted-foreground">
          {title}
        </InsetGroupLabel>
      ) : (
        <InsetGroupLabel render={<h3 />}>{title}</InsetGroupLabel>
      )}
      {info !== undefined && info !== null && <InsetGroupDescription>{info}</InsetGroupDescription>}
    </InsetGroup>
  );
}

/** One contributed page inside a part, titled only when the part holds more than one thing. */
function ContributedPart({
  section,
  titled,
}: {
  section: PluginSectionRef<SettingsSectionCode>;
  titled: boolean;
}) {
  const { Body } = section.code;
  const props = useSectionProps(section.data.key);
  return (
    <div data-settings-anchor={section.data.key} className="scroll-mt-6">
      {titled ? (
        <section className="flex flex-col gap-3">
          <PartHeading title={section.code.label()} info={section.code.info?.()} level="page" />
          <Body {...props} />
        </section>
      ) : (
        <Body {...props} />
      )}
    </div>
  );
}

/** A part of the page: under its heading when the page has both, bare when it has one. */
function Part({
  title,
  info,
  headed,
  children,
}: {
  title: string;
  info: ReactNode | undefined;
  headed: boolean;
  children: ReactNode;
}) {
  if (!headed) return <div className="flex flex-col gap-6">{children}</div>;
  return (
    <section className="flex flex-col gap-3">
      <PartHeading title={title} info={info} level="part" />
      <div className="flex flex-col gap-6">{children}</div>
    </section>
  );
}

export function PluginPageBody({ page, isAdmin }: { page: Page; isAdmin: boolean }) {
  const machines = (useSessionsIfAny()?.machineIds.length ?? 0) > 0;
  const groups = isAdmin && (page.groups.length > 0 || machines);
  const server = isAdmin ? page.server : [];
  const hasServer = groups || server.length > 0;
  const hasPersonal = page.personal.length > 0;
  const headed = hasServer && hasPersonal;
  const personalTitled = page.personal.length > 1;
  const serverTitled = (groups ? 1 : 0) + server.length > 1;
  const loneInfo = (
    sections: ReadonlyArray<PluginSectionRef<SettingsSectionCode>>,
    titled: boolean,
  ) => (!titled && sections.length === 1 ? sections[0]!.code.info?.() : undefined);
  return (
    <div className="flex flex-col gap-6">
      {hasPersonal && (
        <Part
          title={S.settings.pluginPartPersonal}
          info={loneInfo(page.personal, personalTitled)}
          headed={headed}
        >
          {page.personal.map((section) => (
            <ContributedPart key={section.data.key} section={section} titled={personalTitled} />
          ))}
        </Part>
      )}
      {hasServer && (
        <Part
          title={S.settings.pluginPartServer}
          info={groups ? undefined : loneInfo(server, serverTitled)}
          headed={headed}
        >
          {groups && <PluginsSection plugin={page.package} machine={page.machine ?? null} />}
          {server.map((section) => (
            <ContributedPart key={section.data.key} section={section} titled={serverTitled} />
          ))}
        </Part>
      )}
    </div>
  );
}
