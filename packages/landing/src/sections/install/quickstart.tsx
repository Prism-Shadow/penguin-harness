/**
 * The ways to install: the desktop app, or the command line with the two ways to start after it.
 * An address can name the way it means (`#quickstart-install`, `#quickstart-cli`), and lands on it
 * opened.
 */
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { S } from "../../lib/strings";
import { useDownloadSource } from "../../lib/use-download-source";
import { RELEASE_VERSION } from "../../lib/version";
import { DownloadIcon } from "../../components/icons";
import { Section } from "../../components/section";
import { CommandLineGuide } from "./command-line";
import type { LaunchMode } from "./command-line";
import { Choice, Steps } from "./parts";

type Method = "desktop" | "install";

const MEANT: Readonly<Record<string, { method: Method; launch?: LaunchMode }>> = {
  "#quickstart-desktop": { method: "desktop" },
  "#quickstart-install": { method: "install" },
  "#quickstart-web": { method: "install", launch: "web" },
  "#quickstart-cli": { method: "install", launch: "cli" },
};

function Desktop() {
  const T = S.quickstart.desktop;
  return (
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-2">
      <div>
        <h3 className="text-lg font-semibold tracking-tight">{T.title}</h3>
        <p className="mt-2 text-sm leading-6 text-pretty text-gray-600 dark:text-gray-400">
          {T.desc}
        </p>
        <Link
          to="/download"
          className="mt-6 inline-flex h-11 items-center gap-2 rounded-lg bg-gray-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-gray-700 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white"
        >
          <DownloadIcon className="h-4 w-4" />
          {T.cta}
          <span className="text-xs font-medium text-gray-400 tabular-nums dark:text-gray-600">
            {RELEASE_VERSION}
          </span>
        </Link>
      </div>
      <Steps steps={T.steps} />
    </div>
  );
}

/** Asks where the packages are nearest, which is why it is mounted only once it is chosen. */
function FromCommandLine({ start }: { start?: LaunchMode }) {
  return <CommandLineGuide release={useDownloadSource()} start={start} />;
}

export function Quickstart() {
  const T = S.quickstart;
  const { hash } = useLocation();
  const meant = MEANT[hash];
  const [method, setMethod] = useState<Method>(meant?.method ?? "desktop");
  useEffect(() => {
    if (meant) setMethod(meant.method);
  }, [meant]);
  return (
    <Section
      id="quickstart"
      aliases={["install", ...Object.keys(MEANT).map((anchor) => anchor.slice(1))]}
      title={T.title}
      lead={T.lead}
    >
      <Choice
        label={T.chooseInstall}
        options={[
          { id: "desktop", name: T.tabs.desktop },
          { id: "install", name: T.tabs.install },
        ]}
        chosen={method}
        onChoose={setMethod}
        className="mb-8"
      />
      {method === "desktop" ? <Desktop /> : <FromCommandLine start={meant?.launch} />}
    </Section>
  );
}
