import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";

/** Times are "09:00", lengths are minutes, a day is 0 (Sunday) to 6. */
const DEFAULTS = {
  goal: "",
  start: "09:00",
  focus: 25,
  rounds: 8,
  rest: 5,
  showBreaks: true,
  days: [1, 2, 3, 4, 5],
};
type Settings = typeof DEFAULTS;

const isWhole = (value: unknown, from: number, to: number) =>
  Number.isInteger(value) && Number(value) >= from && Number(value) <= to;

/** What is wrong with the settings as a whole: codes, which the page says in words (`refused`). */
function wrongIn(s: Settings): string[] {
  const right = {
    goal: typeof s.goal === "string",
    start: /^([01]\d|2[0-3]):[0-5]\d$/.test(s.start),
    focus: isWhole(s.focus, 5, 120),
    rounds: isWhole(s.rounds, 1, 20),
    rest: isWhole(s.rest, 0, 60),
    showBreaks: typeof s.showBreaks === "boolean",
    days: Array.isArray(s.days) && s.days.every((day) => isWhole(day, 0, 6)),
  };
  const wrong = Object.entries(right).flatMap(([key, isRight]) => (isRight ? [] : [key]));
  if (wrong.length > 0) return wrong;
  const [hours = 0, minutes = 0] = s.start.split(":").map(Number);
  // After the last round there is no break.
  const length = s.rounds * s.focus + (s.rounds - 1) * s.rest;
  return hours * 60 + minutes + length > 24 * 60 ? ["late"] : [];
}

export default {
  modules: {
    Workbench: {
      create({ use }) {
        const host = use.host;
        // Only what somebody changed is stored, so a setting added later has its default.
        const settings = () => ({ ...DEFAULTS, ...(host.getState() as Partial<Settings> | null) });
        // One change after the other, each on the newest state.
        let last: Promise<unknown> = Promise.resolve();
        const next = <T>(work: () => Promise<T>) => {
          const done = last.catch(() => {}).then(work);
          last = done;
          return done;
        };
        return {
          api: {
            main: {
              async handle(req): Promise<WorkbenchResponse> {
                if (req.path !== "/settings")
                  return { status: 404, body: { error: "no such route" } };
                if (req.method === "GET") return { body: { settings: settings() } };
                // Only the settings that were changed are sent: another window's changes stay.
                if (req.method === "PUT") {
                  const sent = Object.entries(req.body ?? {}).filter(([key]) =>
                    Object.hasOwn(DEFAULTS, key),
                  );
                  return next(async () => {
                    const errors = wrongIn({ ...settings(), ...Object.fromEntries(sent) });
                    if (errors.length > 0) return { status: 400, body: { errors } };
                    await host.setState({
                      ...(host.getState() as object | null),
                      ...Object.fromEntries(sent),
                    });
                    return { body: { settings: settings() } };
                  });
                }
                if (req.method === "DELETE")
                  return next(async () => {
                    await host.setState(null);
                    return { body: { settings: settings() } };
                  });
                return { status: 404, body: { error: "no such route" } };
              },
            },
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;
