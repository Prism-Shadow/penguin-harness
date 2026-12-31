/** The close: the customers in one row, then one install call, with the one-line command under it. */
import { Link } from "react-router";
import { S } from "../lib/strings";
import { DOCS_URL, INSTALL_CMD, INSTALL_CMD_WINDOWS } from "../lib/links";
import { detectPlatform } from "../lib/platform";
import { CodeCard } from "../components/code-card";
import { DownloadIcon } from "../components/icons";
import { ListingBadges } from "../components/listing-badges";
import { FlyingPenguin } from "../lib/flight";
import { Section } from "../components/section";
import medicalPhoto from "../assets/case-medical-qc.webp";
import linePhoto from "../assets/case-line-inspection.webp";

/** Index-aligned with S.close.customers. */
const PHOTOS = [medicalPhoto, linePhoto];

export function Close() {
  const T = S.close;
  const windows = detectPlatform() === "windows";
  return (
    <>
      <section aria-label={T.customersLabel} className="px-4 pb-4 sm:px-6">
        <div id="scenarios" className="section-anchor mx-auto max-w-6xl">
          <p className="text-center text-sm font-medium text-gray-500 dark:text-gray-400">
            {T.customersLabel}
          </p>
          <ul className="mt-6 grid gap-4 md:grid-cols-2">
            {T.customers.map((customer, index) => (
              <li
                key={customer.name}
                className="flex items-center gap-4 rounded-xl border border-gray-200 bg-white p-3 sm:gap-5 dark:border-gray-800 dark:bg-gray-900"
              >
                <img
                  src={PHOTOS[index]}
                  alt={customer.alt}
                  loading="lazy"
                  className="h-20 w-24 shrink-0 rounded-lg object-cover sm:h-24 sm:w-36"
                />
                <div className="min-w-0">
                  <h3 className="font-semibold tracking-tight">{customer.name}</h3>
                  <p className="mt-1 text-sm leading-6 text-pretty text-gray-600 dark:text-gray-400">
                    {customer.fact}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* The end of the way: the penguin has nowhere left to go but here. */}
      <div className="mx-auto mt-16 -mb-8 w-28 sm:-mb-14">
        <FlyingPenguin />
      </div>
      <Section
        id="install"
        aliases={[
          "quickstart",
          "quickstart-desktop",
          "quickstart-install",
          "quickstart-web",
          "quickstart-cli",
        ]}
        title={T.title}
        subtitle={T.subtitle}
      >
        <div className="-mt-3 flex flex-wrap items-center justify-center gap-3 sm:-mt-6">
          <Link
            to="/download"
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-gray-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-gray-700 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white"
          >
            <DownloadIcon className="h-4 w-4" />
            {T.download}
          </Link>
          <a
            href={DOCS_URL}
            className="inline-flex h-11 items-center rounded-lg border border-gray-200 bg-white px-5 text-sm font-semibold text-gray-900 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:hover:bg-gray-800"
          >
            {T.docs}
          </a>
        </div>
        <CodeCard
          code={windows ? INSTALL_CMD_WINDOWS : INSTALL_CMD}
          label={windows ? "PowerShell" : "Linux / macOS"}
          className="mx-auto mt-8 max-w-xl"
        />
        <ListingBadges className="mt-8" />
      </Section>
      {/* Older links to the community block: its links are in the footer, right below. */}
      <div id="community" />
    </>
  );
}
