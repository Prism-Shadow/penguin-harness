/**
 * `#contract` section for `/rsi-api`: interactive contract browser mirroring `AmspRecords`
 * with 11 standard methods + 4 core models across 6 groups, native `<select>` on `< md`,
 * structured callouts (`VerificationProof` 8-step checklist, `SessionSnapshot` 3-branch revision
 * merge, `RsiError` 6 recovery actions), syntax-highlighted JSON, and a 5-column responsive
 * field table.
 */
import { useId, useState } from "react";
import { highlightSiteCode, SiteCodeBlock } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";
import type { CatalogItemId } from "../../lib/rsi-api-protocol";
import {
  ERROR_RECOVERY_ACTIONS,
  PROOF_CHECKLIST_STEPS,
  REVISION_MERGE_BRANCHES,
  RSI_CATALOG_DOCS,
  RSI_CATALOG_GROUPS,
  rsiExampleOf,
  type CatalogFieldDoc,
  type RsiCatalogDoc,
} from "../../lib/rsi-api-catalog";
import { RSI_FAMILY_TONES } from "../../lib/rsi-api-tones";
import { Section } from "../../components/section";

const ALL_ITEMS = RSI_CATALOG_GROUPS.flatMap((group) => group.items);

const CODE_BOX =
  "amsp-code overflow-hidden rounded-lg border border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-900";

const EXAMPLE_CHARS = 40;
const shorten = (text: string) =>
  text.length > EXAMPLE_CHARS ? `${text.slice(0, EXAMPLE_CHARS - 1)}…` : text;

const TH =
  "border-b border-gray-200 py-2 pr-4 text-left text-xs font-medium text-gray-500 dark:border-gray-800 dark:text-gray-400";
const TD = "border-b border-gray-200 py-2 pr-4 align-top dark:border-gray-800";

export function RsiApiContract() {
  const C = S.rsiApi.contract;
  const [chosenId, setChosenId] = useState<CatalogItemId>("harness.info");
  const detailId = useId();
  const doc = RSI_CATALOG_DOCS[chosenId];

  return (
    <Section id="contract" title={C.title} subtitle={C.subtitle}>
      <div className="grid gap-x-10 gap-y-6 md:grid-cols-[14rem_minmax(0,1fr)]">
        <label className="md:hidden">
          <span className="sr-only">{C.choose}</span>
          <select
            value={chosenId}
            onChange={(event) => {
              const found = ALL_ITEMS.find((id) => id === event.target.value);
              if (found) setChosenId(found);
            }}
            className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 font-mono text-sm dark:border-gray-800 dark:bg-gray-950"
          >
            {RSI_CATALOG_GROUPS.map((group) => (
              <optgroup key={group.id} label={C.families[group.id]}>
                {group.items.map((itemId) => (
                  <option key={itemId} value={itemId}>
                    {itemId}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>

        <nav aria-label={C.choose} className="hidden md:block">
          {RSI_CATALOG_GROUPS.map((group) => {
            const tone = RSI_FAMILY_TONES[group.id];
            return (
              <div key={group.id} className="mb-4">
                <p className="mb-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
                  {C.families[group.id]}
                </p>
                <ul>
                  {group.items.map((itemId) => {
                    const active = itemId === chosenId;
                    return (
                      <li key={itemId}>
                        <button
                          type="button"
                          aria-controls={detailId}
                          aria-current={active || undefined}
                          onClick={() => setChosenId(itemId)}
                          className={`-ml-2 w-full rounded-md px-2 py-1 text-left font-mono text-xs leading-5 transition-opacity ${tone.ink} ${
                            active ? `font-semibold ${tone.ground}` : "opacity-80 hover:opacity-100"
                          }`}
                        >
                          {itemId}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        <div id={detailId} className="min-w-0">
          <ContractDetail doc={doc} />
        </div>
      </div>
    </Section>
  );
}

function ContractDetail({ doc }: { doc: RsiCatalogDoc }) {
  const C = S.rsiApi.contract;
  const words = C.items[doc.id];
  const tone = RSI_FAMILY_TONES[doc.family];

  return (
    <article>
      <h3 className="font-mono text-xl font-semibold tracking-tight">{doc.id}</h3>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
        <span className={`rounded-sm px-2 py-0.5 font-medium ${tone.ground} ${tone.ink}`}>
          {C.kinds[doc.kind]}
        </span>
        {doc.httpMethod && doc.route && (
          <span className="rounded-sm bg-gray-100 px-2 py-0.5 font-mono text-gray-900 dark:bg-gray-800 dark:text-gray-100">
            {doc.httpMethod} {doc.route}
          </span>
        )}
        <span>
          <span className="text-gray-500 dark:text-gray-400">{C.meta.provider}: </span>
          {C.providers[doc.provider]}
        </span>
        <span>
          <span className="text-gray-500 dark:text-gray-400">{C.meta.idempotency}: </span>
          <span className="font-mono">{doc.idempotency}</span>
        </span>
        <span>
          <span className="text-gray-500 dark:text-gray-400">{C.meta.scope}: </span>
          <span className="font-mono">{doc.scope}</span>
        </span>
      </div>

      <p className="mt-3 text-sm leading-6 text-gray-600 dark:text-gray-300">{words.summary}</p>

      {doc.id === "VerificationProof" && <ProofChecklistCallout />}
      {(doc.id === "SessionSnapshot" || doc.id === "traces.push") && <RevisionMergeCallout />}
      {doc.id === "RsiError" && <ErrorRecoveryCallout />}

      <h4 className="mt-6 text-xs font-semibold text-gray-500 dark:text-gray-400">
        {C.exampleLabel}
      </h4>
      <div className={`mt-2 ${CODE_BOX}`}>
        <SiteCodeBlock
          code={JSON.stringify(doc.example, null, 2)}
          language="json"
          highlight={highlightSiteCode}
        />
      </div>

      <h4 className="mt-6 text-xs font-semibold text-gray-500 dark:text-gray-400">
        {C.fieldsLabel}
      </h4>
      <ContractFieldTable doc={doc} />
    </article>
  );
}

function ProofChecklistCallout() {
  const P = S.rsiApi.contract.proofChecklist;
  return (
    <div className="mt-5 rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-gray-900">
      <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{P.title}</h4>
      <p className="mt-1 text-xs leading-5 text-gray-600 dark:text-gray-300">{P.subtitle}</p>
      <ol className="mt-3 grid gap-2.5 sm:grid-cols-2">
        {PROOF_CHECKLIST_STEPS.map((entry) => {
          const copy = P.steps[entry.id];
          return (
            <li
              key={entry.id}
              className="rounded-md border border-gray-200 bg-white p-2.5 dark:border-gray-800 dark:bg-gray-950"
            >
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-xs font-semibold text-brand-700 tabular-nums dark:text-brand-300">
                  {entry.step}.
                </span>
                <span className="text-xs font-semibold text-gray-900 dark:text-gray-100">
                  {copy.title}
                </span>
              </div>
              <p className="mt-1 text-xs leading-5 text-gray-600 dark:text-gray-300">
                {copy.detail}
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function RevisionMergeCallout() {
  const M = S.rsiApi.contract.revisionMerge;
  return (
    <div className="mt-5 rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-gray-900">
      <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{M.title}</h4>
      <p className="mt-1 text-xs leading-5 text-gray-600 dark:text-gray-300">{M.subtitle}</p>
      <div className="mt-3 space-y-2">
        {REVISION_MERGE_BRANCHES.map((branch) => (
          <div
            key={branch.id}
            className="rounded-md border border-gray-200 bg-white p-3 text-xs dark:border-gray-800 dark:bg-gray-950"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono font-semibold text-brand-700 dark:text-brand-300">
                {branch.relation}
              </span>
              <span className="font-mono text-gray-500 dark:text-gray-400">
                {M.head.note}: {branch.errorCodes.join(", ")}
              </span>
            </div>
            <p className="mt-1 leading-5 text-gray-700 dark:text-gray-200">
              {M.branches[branch.id]}
            </p>
            <p className="mt-1 font-mono text-gray-500 dark:text-gray-400">
              {M.head.snapshot}: {branch.snapshotResult} / {M.head.delta}: {branch.deltaResult}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ErrorRecoveryCallout() {
  const E = S.rsiApi.contract.errorRecovery;
  return (
    <div className="mt-5 rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-gray-900">
      <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{E.title}</h4>
      <p className="mt-1 text-xs leading-5 text-gray-600 dark:text-gray-300">{E.subtitle}</p>
      <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
        {ERROR_RECOVERY_ACTIONS.map((entry) => {
          const copy = E.actions[entry.id];
          return (
            <div
              key={entry.id}
              className="rounded-md border border-gray-200 bg-white p-3 text-xs dark:border-gray-800 dark:bg-gray-950"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-semibold text-gray-900 dark:text-gray-100">{copy.label}</span>
                <span className="rounded-sm bg-gray-100 px-1.5 py-0.5 text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                  {E.actors[entry.actor]}
                </span>
              </div>
              <p className="mt-1 font-mono text-gray-500 dark:text-gray-400">
                {entry.codes.join(", ")}
              </p>
              <p className="mt-1 leading-5 text-gray-600 dark:text-gray-300">{copy.guidance}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ContractFieldTable({ doc }: { doc: RsiCatalogDoc }) {
  const C = S.rsiApi.contract;
  const fieldDocs = C.items[doc.id].fields as Record<string, string>;
  const rows = doc.fields.map((field: CatalogFieldDoc) => ({
    field,
    meaning: fieldDocs[field.path] ?? "",
    example: rsiExampleOf(doc, field),
  }));

  return (
    <>
      <table className="mt-2 hidden w-full table-fixed text-sm leading-6 md:table">
        <colgroup>
          <col className="w-[22%]" />
          <col className="w-[20%]" />
          <col className="w-[10%]" />
          <col />
          <col className="w-[22%]" />
        </colgroup>
        <thead>
          <tr>
            <th className={TH}>{C.head.field}</th>
            <th className={TH}>{C.head.type}</th>
            <th className={TH}>{C.head.required}</th>
            <th className={TH}>{C.head.meaning}</th>
            <th className={`${TH} pr-0`}>{C.head.example}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ field, meaning, example }) => (
            <tr key={field.path}>
              <td
                className={`${TD} font-mono text-xs font-medium break-words text-gray-900 dark:text-gray-100`}
              >
                {field.path}
              </td>
              <td
                className={`${TD} font-mono text-xs break-words text-gray-600 dark:text-gray-300`}
              >
                {field.type}
              </td>
              <td className={`${TD} text-xs`}>
                <FieldRequired required={field.required} />
              </td>
              <td className={`${TD} text-gray-600 dark:text-gray-300`}>{meaning}</td>
              <td
                className={`${TD} pr-0 font-mono text-xs break-words text-gray-600 dark:text-gray-300`}
              >
                {example === null ? "—" : shorten(example)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="mt-2 divide-y divide-gray-200 border-y border-gray-200 md:hidden dark:divide-gray-800 dark:border-gray-800">
        {rows.map(({ field, meaning, example }) => (
          <li key={field.path} className="py-2.5 text-sm leading-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-mono text-xs font-medium break-all">{field.path}</span>
              <span className="text-xs">
                <FieldRequired required={field.required} />
              </span>
            </div>
            <p className="font-mono text-xs break-words text-gray-500 dark:text-gray-400">
              {field.type}
            </p>
            <p className="mt-0.5 text-gray-600 dark:text-gray-300">{meaning}</p>
            {example !== null && (
              <p className="mt-0.5 font-mono text-xs break-all text-gray-500 dark:text-gray-400">
                {shorten(example)}
              </p>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function FieldRequired({ required }: { required: boolean }) {
  const C = S.rsiApi.contract;
  return required ? (
    <span className="font-medium text-gray-900 dark:text-gray-100">{C.required}</span>
  ) : (
    <span className="text-gray-500 dark:text-gray-400">{C.optional}</span>
  );
}
