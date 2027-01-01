/** The two companies that run agents built with PenguinHarness in production, side by side. */
import { Still } from "../components/still";
import { S } from "../lib/strings";
import { HomeSection } from "../components/section";
import medicalPhoto from "../assets/case-medical-qc.webp";
import linePhoto from "../assets/case-line-inspection.webp";

/** Index-aligned with S.scenarios.items. */
const PHOTOS = [medicalPhoto, linePhoto];

export function Scenarios() {
  const T = S.scenarios;
  return (
    <HomeSection id="scenarios" title={T.title}>
      <ul className="grid gap-12 md:grid-cols-2 md:gap-8">
        {T.items.map((item, index) => (
          <li key={item.title} className="flex flex-col">
            <Still
              src={PHOTOS[index]}
              alt={item.alt}
              loading="lazy"
              className="aspect-[16/9] w-full rounded-lg object-cover"
            />
            <h3 className="mt-5 text-lg font-semibold tracking-tight">{item.title}</h3>
            <p className="mt-2 text-base leading-7 text-pretty text-(--look-soft)">{item.body}</p>
            <dl className="mt-auto grid grid-cols-2 gap-x-6 pt-5">
              {item.measures.map(({ value, label }) => (
                <div key={label} className="flex flex-col border-t border-(--look-line) pt-3">
                  <dt className="mt-1 text-sm text-(--look-soft)">{label}</dt>
                  <dd className="order-first text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </HomeSection>
  );
}
