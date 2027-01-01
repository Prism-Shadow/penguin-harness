/**
 * An Agent that works through a web form: the requests that wait on the left, the browser with the
 * form and the Agent's pointer in the middle, and on the right what it reads and what it has done.
 * It fills in what the message says, asks for what it does not say, and never submits by itself.
 * The visitor can take over at any field and hand back.
 *
 * The form is a page of our own under a name that leads nowhere; nothing is sent.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { approversOf, amountOf, EMPTY, FIELDS, missing, nextField, REQUESTS } from "./requests";
import type { Field, Form, Request } from "./requests";
import { STRINGS } from "./strings";

export interface CaseProps {
  lang: "zh" | "en";
  dark: boolean;
  /** On the screen: without it nothing runs. */
  active: boolean;
  /** Nothing moves until the visitor acts. */
  still: boolean;
  asset: (name: string) => string;
  keep?: string;
  onUse?: () => void;
}
type Words = (typeof STRINGS)["zh"];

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

export function App({ lang, dark, active, still, onUse }: CaseProps) {
  const T = STRINGS[lang];
  const requests = REQUESTS[lang];
  const [entries, setEntries] = useState<readonly Entry[]>(() =>
    requests.map((request, i) => ({ form: i === 0 ? filled(request) : EMPTY, sent: false })),
  );
  const [at, setAt] = useState(0);
  const [yours, setYours] = useState(false);
  const request = requests[at]!;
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
  const approvers = approversOf(amountOf(form.amount), lang);
  const stateOf = ({ form: one, sent: gone }: Entry, i: number): keyof Words["states"] => {
    if (gone) return "sent";
    if (missing(one).length === 0) return "ready";
    if (i === at && nextField(one, requests[i]!)) return "filling";
    return nextField(one, requests[i]!) ? "todo" : "asks";
  };
  const says = yours
    ? T.you
    : working
      ? T.agent
      : lacks.length
        ? T.asks(
            lacks
              .map((name) => T.form.labels[name].replace(/[（(].*/, "").trim())
              .join(lang === "zh" ? "、" : ", "),
          )
        : T.waits;
  const left = entries.findIndex((entry, i) => i !== at && !entry.sent);
  const submit = () => {
    change(at, { sent: true });
    setYours(false);
  };
  const again = () => {
    setEntries(requests.map(() => ({ form: EMPTY, sent: false })));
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
        <nav className="approval-queue" aria-label={T.queue}>
          <h3>{T.queue}</h3>
          {requests.map((one, i) => {
            const state = stateOf(entries[i]!, i);
            return (
              <button
                key={one.id}
                type="button"
                aria-current={i === at ? "true" : undefined}
                onClick={() => open(i)}
              >
                <b>{one.values.title!.value}</b>
                <span>{one.from}</span>
                <i data-state={state}>{T.states[state]}</i>
              </button>
            );
          })}
        </nav>

        <div className="approval-browser" data-agent={working}>
          <div className="approval-bar">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2M3.5 7h9v6.5h-9z" />
            </svg>
            <span>approval.example.com/new</span>
          </div>
          {sent ? (
            <Receipt T={T} form={form} approvers={approvers} />
          ) : (
            <FormPage
              T={T}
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

        <aside className="approval-side">
          <section className="approval-message">
            <h3>{T.message}</h3>
            <p>
              <Read text={request.message} part={working ? request.values[field!]!.read : ""} />
            </p>
          </section>
          <ol>
            {FIELDS.map((name) => (
              <Step
                key={name}
                state={
                  form[name]
                    ? "done"
                    : name === field && working
                      ? "now"
                      : request.values[name]
                        ? "later"
                        : "asks"
                }
              >
                {T.steps[name]}
              </Step>
            ))}
            <Step state={approvers.length ? "done" : "later"}>{T.steps.approvers}</Step>
            <Step state={sent ? "done" : lacks.length ? "later" : "now"}>{T.steps.confirm}</Step>
          </ol>
          <div className="approval-act">
            <p role="status">{sent ? (left < 0 ? T.all : T.done.title) : says}</p>
            <div>{buttons}</div>
          </div>
        </aside>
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

function Step({
  state,
  children,
}: {
  state: "done" | "now" | "later" | "asks";
  children: ReactNode;
}) {
  return (
    <li data-state={state}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        {state === "done" ? <path d="m3.5 8.5 3 3 6-7" /> : <circle cx="8" cy="8" r="3" />}
      </svg>
      {children}
    </li>
  );
}

function FormPage({
  T,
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
  T: Words;
  form: Form;
  approvers: readonly ("manager" | "finance")[];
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
          (target === "submit" ? to.width * 0.86 : Math.min(to.width * 0.55, 190)),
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
  const labels = T.form.labels;
  return (
    <div ref={page} className="approval-form">
      <h2>{T.form.heading}</h2>
      <label data-wide>
        {labels.title}
        <input {...props("title")} />
      </label>
      <label>
        {labels.kind}
        <select {...props("kind")}>
          <option value="">{T.form.choose}</option>
          {Object.entries(T.form.kinds).map(([kind, name]) => (
            <option key={kind} value={kind}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {labels.amount}
        <input inputMode="numeric" {...props("amount")} />
      </label>
      <label data-wide>
        {labels.vendor}
        <input {...props("vendor")} />
      </label>
      <label data-wide>
        {labels.reason}
        <input {...props("reason")} />
      </label>
      <div className="approval-who" data-wide>
        <span>{T.form.approvers}</span>
        {approvers.length ? (
          <p>
            {approvers.map((who) => (
              <b key={who}>{T.form.who[who]}</b>
            ))}
          </p>
        ) : (
          <p>{T.form.later}</p>
        )}
        <button type="button" data-field="submit" disabled={!ready} onClick={onSubmit}>
          {T.form.send}
        </button>
      </div>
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
function Receipt({
  T,
  form,
  approvers,
}: {
  T: Words;
  form: Form;
  approvers: readonly ("manager" | "finance")[];
}) {
  return (
    <div className="approval-form approval-receipt">
      <h2>{T.done.title}</h2>
      <p>{form.title}</p>
      <ol>
        <li data-state="done">
          <b>{T.done.applicant}</b>
          {T.done.sent}
        </li>
        {approvers.map((who, i) => (
          <li key={who} data-state={i === 0 ? "now" : "later"}>
            <b>{T.form.who[who]}</b>
            {i === 0 ? T.done.now : T.done.later}
          </li>
        ))}
      </ol>
    </div>
  );
}
