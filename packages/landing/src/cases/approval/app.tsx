/**
 * An Agent that works in the user's own browser: on the left the requests that wait, the message it
 * reads and what there is to decide; beside them the browser, with the company's purchasing site in
 * the tab in front and the Agent's pointer on it. It fills in what the message says, asks for what
 * it does not say, and never submits by itself. The visitor can take over at any field and hand back.
 *
 * The site is a page of our own under a name that leads nowhere; nothing is sent.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { approversOf, amountOf, EMPTY, FIELDS, missing, nextField, REQUESTS } from "./requests";
import type { Approver, Field, Form, Request } from "./requests";
import { BROWSER, SITE, T } from "./strings";

export interface CaseProps {
  dark: boolean;
  /** On the screen: without it nothing runs. */
  active: boolean;
  /** Nothing moves until the visitor acts. */
  still: boolean;
  asset: (name: string) => string;
  keep?: string;
  onUse?: () => void;
}

/** The pointer's way to a field, and the typing of its value, ms. */
const WAY_MS = 420;
const TYPE_MS = 420;
const LOOK_MS = 1500;

interface Entry {
  form: Form;
  sent: boolean;
}
const filled = (request: Request): Form => ({
  ...EMPTY,
  ...Object.fromEntries(Object.entries(request.values).map(([field, { value }]) => [field, value])),
});

export function App({ dark, active, still, onUse }: CaseProps) {
  const [entries, setEntries] = useState<readonly Entry[]>(() =>
    REQUESTS.map((request, i) => ({ form: i === 0 ? filled(request) : EMPTY, sent: false })),
  );
  const [at, setAt] = useState(0);
  const [yours, setYours] = useState(false);
  const request = REQUESTS[at]!;
  const { form, sent } = entries[at]!;
  const lacks = missing(form);
  const field = sent ? null : nextField(form, request);
  const working = field !== null && !yours;

  const change = (index: number, entry: Partial<Entry>) =>
    setEntries((now) => now.map((one, i) => (i === index ? { ...one, ...entry } : one)));
  const write = (name: Field, value: string) => change(at, { form: { ...form, [name]: value } });
  const open = (index: number) => {
    setAt(index);
    setYours(false);
  };

  // At work once, by itself: while the first request waits, the next one is filled in.
  const own = useRef(false);
  useEffect(() => {
    if (!active || still || own.current) return;
    const timer = window.setTimeout(() => {
      // The visitor was quicker.
      if (own.current) return;
      own.current = true;
      open(1);
    }, LOOK_MS);
    return () => window.clearTimeout(timer);
  }, [active, still]);
  const use = () => {
    own.current = true;
    onUse?.();
  };

  // One field after the other: the pointer goes there, then the value is written.
  const [typed, setTyped] = useState("");
  useEffect(() => {
    if (!active || !working || !field) return;
    const { value } = request.values[field]!;
    const done = () => {
      setTyped("");
      write(field, value);
    };
    if (still) return done();
    let timer = 0;
    const type = (count: number) => {
      if (field === "kind" || count > value.length) return done();
      setTyped(value.slice(0, count));
      timer = window.setTimeout(() => type(count + 1), TYPE_MS / value.length);
    };
    timer = window.setTimeout(() => type(1), WAY_MS + 80);
    return () => {
      window.clearTimeout(timer);
      setTyped("");
    };
  }, [active, working, field, still, at]);

  const shown: Form = field && typed ? { ...form, [field]: typed } : form;
  const approvers = approversOf(amountOf(form.amount));
  const stateOf = ({ form: one, sent: gone }: Entry, i: number): keyof typeof T.states => {
    if (gone) return "sent";
    if (missing(one).length === 0) return "ready";
    if (i === at && nextField(one, REQUESTS[i]!)) return "filling";
    return nextField(one, REQUESTS[i]!) ? "todo" : "asks";
  };
  const says = yours
    ? T.you
    : working
      ? T.agent
      : lacks.length
        ? T.asks(
            lacks.map((name) => SITE.labels[name].replace(/ \(.*/, "").toLowerCase()).join(", "),
          )
        : T.waits;
  const left = entries.findIndex((entry, i) => i !== at && !entry.sent);
  const submit = () => {
    change(at, { sent: true });
    setYours(false);
  };
  const again = () => {
    setEntries(REQUESTS.map(() => ({ form: EMPTY, sent: false })));
    open(0);
  };

  const buttons = sent ? (
    <button type="button" data-main onClick={() => (left < 0 ? again() : open(left))}>
      {left < 0 ? T.again : T.next}
    </button>
  ) : (
    <>
      {yours && field && (
        <button type="button" onClick={() => setYours(false)}>
          {T.back}
        </button>
      )}
      {working ? (
        <button type="button" onClick={() => setYours(true)}>
          {T.take}
        </button>
      ) : (
        <button type="button" data-main disabled={lacks.length > 0} onClick={submit}>
          {T.submit}
        </button>
      )}
    </>
  );

  return (
    <div className="case-approval" data-dark={dark} onPointerDown={use} onKeyDown={use}>
      <div className="approval-page">
        <aside className="approval-side">
          <nav className="approval-queue" aria-label={T.queue}>
            <h3>{T.queue}</h3>
            {REQUESTS.map((one, i) => {
              const state = stateOf(entries[i]!, i);
              return (
                <button
                  key={one.id}
                  type="button"
                  aria-current={i === at ? "true" : undefined}
                  onClick={() => open(i)}
                >
                  <b>{one.values.title!.value}</b>
                  <span>{one.team}</span>
                  <i data-state={state}>{T.states[state]}</i>
                </button>
              );
            })}
          </nav>
          <section className="approval-message">
            <h3>{request.from}</h3>
            <p>
              <Read text={request.message} part={working ? request.values[field!]!.read : ""} />
            </p>
          </section>
          <div className="approval-act">
            <p role="status">{sent ? (left < 0 ? T.all : SITE.done) : says}</p>
            <div>{buttons}</div>
          </div>
        </aside>

        <div className="approval-browser" data-agent={working}>
          <Chrome sent={sent ? { number: FIRST + at, title: form.title } : null} />
          <div className="approval-site">
            <header>
              <Icon name="site" />
              <b>{SITE.name}</b>
              <span>
                <Icon name="search" />
                {SITE.search}
              </span>
              <i>{SITE.user}</i>
            </header>
            <ul>
              {SITE.menu.map((name, i) => (
                <li key={name} data-here={i === 1}>
                  <Icon name={MENU[i]!} />
                  {name}
                </li>
              ))}
            </ul>
            {sent ? (
              <Receipt form={form} approvers={approvers} />
            ) : (
              <FormPage
                request={request}
                form={shown}
                approvers={approvers}
                target={working ? field : yours ? null : (lacks[0] ?? "submit")}
                moving={working}
                quick={still}
                onTake={() => setYours(true)}
                onWrite={write}
                ready={lacks.length === 0}
                onSubmit={submit}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const MENU = ["home", "list", "box", "shop", "chart", "truck"] as const;
/** Line drawings on a grid of 16. */
const ICONS = {
  home: "M2.5 7.5 8 3l5.5 4.5M4 6.5V13h8V6.5",
  list: "M6 4h7.5M6 8h7.5M6 12h7.5M2.5 4h.6M2.5 8h.6M2.5 12h.6",
  box: "M2.5 5 8 2.5 13.5 5v6L8 13.5 2.5 11zM2.5 5 8 7.5 13.5 5M8 7.5v6",
  shop: "M3 7v6.5h10V7M2 6.5 3.5 2.5h9L14 6.5a2 2 0 0 1-4 0 2 2 0 0 1-4 0 2 2 0 0 1-4 0",
  chart: "M2.5 2.5v11h11M5.5 11V8M8.5 11V5M11.5 11V7",
  truck:
    "M1.5 4h8v7h-8zM9.5 6.5h3l2 2.5v2h-5M4 13.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4M11.5 13.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4",
  search: "M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9M10.5 10.5 14 14",
  mail: "M2 4h12v8.5H2zM2 4.5l6 4.5 6-4.5",
  sheet: "M3 2.5h10v11H3zM3 6h10M3 9.7h10M7 6v7.5",
  date: "M2.5 4h11v9.5h-11zM2.5 7h11M5.5 2.5V5M10.5 2.5V5",
  site: "M4 13.5V3h8M4 8h6",
  back: "M13 8H3.5M8 3.5 3.5 8 8 12.5",
  on: "M3 8h9.5M8 3.5 12.5 8 8 12.5",
  again: "M12.9 9.5A5.2 5.2 0 1 1 13 6.3M13.2 2.8v3.7H9.5",
  safe: "M2.5 5h5M11.5 5h2M2.5 11h2M8.5 11h5M9.5 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4M6.5 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  star: "m8 2.3 1.75 3.6 3.95.55-2.87 2.77.7 3.93L8 11.28l-3.53 1.87.7-3.93L2.3 6.45l3.95-.55z",
  parts:
    "M3 5.5h3V5a1.5 1.5 0 0 1 3 0v.5h3v3h.5a1.5 1.5 0 0 1 0 3H12v2.5H3v-3h.5a1.5 1.5 0 0 0 0-3H3z",
  more: "M8 3.5h.01M8 8h.01M8 12.5h.01",
  close: "m4.5 4.5 7 7M11.5 4.5l-7 7",
  plus: "M8 3v10M3 8h10",
  down: "m4 6 4 4 4-4",
  penguin:
    "M8 2c-2.6 0-4 2-4 4.8C4 10.5 5.5 13.5 8 13.5s4-3 4-6.7C12 4 10.6 2 8 2zM6.5 5.5h.01M9.5 5.5h.01M7 7.5h2L8 9z",
} as const;
function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" data-icon={name}>
      <path d={ICONS[name]} />
    </svg>
  );
}

/** The number the site gives the first request, for its address. */
const FIRST = 2041;
/** The browser's own part of its window. It is there to be recognised, not to be used. */
function Chrome({ sent }: { sent: { number: number; title: string } | null }) {
  return (
    <div className="approval-chrome" aria-hidden="true">
      <div className="approval-tabs">
        <span className="approval-lights">
          <i />
          <i />
          <i />
        </span>
        {BROWSER.tabs.map(({ icon, name }, i) => (
          <span key={icon} className="approval-tab" data-front={i === 1}>
            <Icon name={icon} />
            <span>{name || BROWSER.front(sent?.title)}</span>
            <Icon name="close" />
          </span>
        ))}
        <Icon name="plus" />
        <Icon name="down" />
      </div>
      <div className="approval-tools">
        <Icon name="back" />
        <Icon name="on" />
        <Icon name="again" />
        <p>
          <Icon name="safe" />
          <span>
            {BROWSER.host}
            <i>{BROWSER.path(sent?.number)}</i>
          </span>
          <Icon name="star" />
        </p>
        <span className="approval-ours">
          <svg viewBox="0 0 16 16" data-icon="penguin">
            <path d="M8 1C5 1 3.7 3.3 3.7 6.3L2.3 10.5l1.7-.6c.2 3 1.7 4.7 4 4.7s3.8-1.7 4-4.7l1.7.6-1.4-4.2C12.3 3.3 11 1 8 1Z" />
            <path d="M8 6.8c-.8-.9-2.8-1.3-2.8.8 0 3.6.9 5.7 2.8 5.7s2.8-2.1 2.8-5.7c0-2.1-2-1.7-2.8-.8Z" />
          </svg>
        </span>
        <Icon name="parts" />
        <b>J</b>
        <Icon name="more" />
      </div>
    </div>
  );
}

/** The message, with the words marked that are being read. */
function Read({ text, part }: { text: string; part: string }) {
  const from = part ? text.indexOf(part) : -1;
  if (from < 0) return text;
  return (
    <>
      {text.slice(0, from)}
      <mark>{part}</mark>
      {text.slice(from + part.length)}
    </>
  );
}

function FormPage({
  request,
  form,
  approvers,
  target,
  moving,
  quick,
  ready,
  onTake,
  onWrite,
  onSubmit,
}: {
  request: Request;
  form: Form;
  approvers: readonly Approver[];
  /** Where the Agent's pointer is; nowhere while the visitor has the form. */
  target: Field | "submit" | null;
  moving: boolean;
  quick: boolean;
  /** Nothing is missing. */
  ready: boolean;
  onTake: () => void;
  onWrite: (field: Field, value: string) => void;
  onSubmit: () => void;
}) {
  const page = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const box = page.current!;
      const goal = target && box.querySelector<HTMLElement>(`[data-field="${target}"]`);
      if (!goal) return setSpot(null);
      const from = box.getBoundingClientRect();
      const to = goal.getBoundingClientRect();
      setSpot({
        // On a button it leaves the word free.
        x:
          to.left -
          from.left +
          (target === "submit" ? to.width * 0.9 : Math.min(to.width * 0.62, 250)),
        y: to.top - from.top + box.scrollTop + to.height * 0.66,
      });
    };
    place();
    const sizes = new ResizeObserver(place);
    sizes.observe(page.current!);
    return () => sizes.disconnect();
  }, [target]);

  const props = (field: Field) => ({
    "data-field": field,
    "data-now": moving && target === field,
    value: form[field],
    onFocus: onTake,
    onChange: (event: { target: { value: string } }) => onWrite(field, event.target.value),
  });
  const { labels } = SITE;
  return (
    <div ref={page} className="approval-form">
      <p className="approval-path">{SITE.path}</p>
      <h2>
        {SITE.heading}
        <i>{SITE.draft}</i>
      </h2>
      <div className="approval-fields">
        <label data-wide>
          {labels.title}
          <input {...props("title")} />
        </label>
        <label>
          {labels.kind}
          <select {...props("kind")}>
            <option value="">{SITE.choose}</option>
            {Object.entries(SITE.kinds).map(([kind, name]) => (
              <option key={kind} value={kind}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {labels.amount}
          <span className="approval-money">
            <input inputMode="decimal" {...props("amount")} />
          </span>
        </label>
        <label data-wide>
          {labels.vendor}
          <input {...props("vendor")} />
        </label>
        <label data-wide>
          {labels.reason}
          <input {...props("reason")} />
        </label>
      </div>
      <aside>
        <dl>
          <dt>{SITE.requester}</dt>
          <dd>{request.from}</dd>
          <dt>{SITE.team}</dt>
          <dd>{request.team}</dd>
        </dl>
        <h3>{SITE.approvals}</h3>
        {approvers.length ? (
          <ol>
            {approvers.map((who) => (
              <li key={who}>{SITE.who[who]}</li>
            ))}
          </ol>
        ) : (
          <p>{SITE.later}</p>
        )}
      </aside>
      <button type="button" data-field="submit" disabled={!ready} onClick={onSubmit}>
        {SITE.send}
      </button>
      {spot && (
        <svg
          className="approval-hand"
          data-quick={quick}
          viewBox="0 0 24 24"
          style={{ translate: `${spot.x}px ${spot.y}px` }}
          aria-hidden="true"
        >
          <path d="M5.5 3.2v17.6c0 .45.54.67.85.35l4.86-4.86a.5.5 0 0 1 .35-.15h6.87a.5.5 0 0 0 .35-.85L6.35 2.85a.5.5 0 0 0-.85.35Z" />
        </svg>
      )}
    </div>
  );
}

/** What the site shows once the request is in: who has it now. */
function Receipt({ form, approvers }: { form: Form; approvers: readonly Approver[] }) {
  return (
    <div className="approval-form approval-receipt">
      <p className="approval-path">{SITE.path}</p>
      <h2>{form.title}</h2>
      <p className="approval-banner" role="status">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="m3.5 8.5 3 3 6-7" />
        </svg>
        <b>{SITE.done}</b>
      </p>
      <dl>
        <dt>{SITE.labels.vendor}</dt>
        <dd>{form.vendor}</dd>
        <dt>{SITE.labels.amount}</dt>
        <dd>${amountOf(form.amount).toLocaleString("en-US")}</dd>
        <dt>{SITE.labels.kind}</dt>
        <dd>{SITE.kinds[form.kind as keyof typeof SITE.kinds]}</dd>
        <dt>{SITE.labels.reason}</dt>
        <dd>{form.reason}</dd>
      </dl>
      <h3>{SITE.approvals}</h3>
      <ol>
        {approvers.map((who, i) => (
          <li key={who} data-now={i === 0}>
            {SITE.who[who]}
            <span>{i === 0 ? SITE.now : SITE.next}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
